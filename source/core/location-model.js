/* ───────────────────────── Vehicle location model ─────────────────────────
 * One model for every surface: the Summary, the Expandable row, the Popup Quick Action, the shared window
 * and the Control Center. It reads one Home Assistant device_tracker, checks the coordinates, resolves the Home
 * Assistant zone and says how old the reading is. It never renders, never polls, never stores and never sends
 * anything. The coordinates stay in the browser: no request, no log line, no file.
 * A missing, unknown or unavailable reading is a normal state, not an error. */
const LOCATION_MODES = ["expand", "popup", "trips"];
/* One zoom for every surface (the map card's default_zoom and the engine's own zoom). 15 showed about 1.3 km across
 * the 348 px hero, so a street name was unreadable; 16 shows about 650 m and keeps the car in its context. The modal is
 * large enough for 16 as well, so a marker never jumps when the window opens. */
const LOCATION_ZOOM = 16;
const LOCATION_EARTH_R = 6371000;
const LOCATION_ZONE_CACHE = new WeakMap();

/* What the card shows; Expandable is the default. Two choices were retired after 2.1.5 and are still read: "embed" is the
 * Summary, "hero" is Popup with the map button in the vehicle image. */
function locMode(c) {
  const mode = c ? c.location_mode : "";
  return mode === "embed" ? "trips" : mode === "hero" ? "popup" : LOCATION_MODES.includes(mode) ? mode : "expand";
}
/* The map button in the vehicle image: a switch of its own, next to any display mode. Hiding the section takes only the
 * part on the card away; an older "hero" card, where it took the button too, stays as it was. */
function locHero(c) { return !!c && (c.location_hero === true || (c.location_mode === "hero" && !(c.hidden || []).includes("location"))); }
/* One rule for the part on the card, the button and the map button: with "hide" on they need a real reading. */
function locShown(m) { return m.configured && (m.status === "ok" || !m.hide); }

/* A number or null. Zero is a real value: it is never treated as "missing". */
function locNum(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/* The coordinate pair, only when both values are finite and inside the allowed range. A valid zero stays valid. */
function locCoord(lat, lon) {
  const a = locNum(lat), b = locNum(lon);
  if (a === null || b === null || a < -90 || a > 90 || b < -180 || b > 180) return null;
  return { lat: a, lon: b };
}

/* Home Assistant reports a zone as its name turned into a key (slugify: lower case, runs of anything else become
 * one underscore). zone.home keeps that key when its friendly name is renamed, so both are kept and compared. */
function locSlug(value) {
  return String(value || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

/* For a zone or an entity icon: Material Design icons only (what the Home Assistant phone apps can draw). */
function locIcon(value, fallback) { const v = String(value || "").trim(); return /^mdi:[a-z0-9-]{1,80}$/.test(v) ? v : fallback; }

/* ── Which way the car points ──
 * The tracker's own `heading` wins when it has one (0 is what a parked car sends, so it is not a direction).
 * Otherwise the direction is the bearing between two positions at least LOCATION_TURN_M apart, so GPS wander never
 * turns the car; with neither, the last direction stays. */
const LOCATION_TURN_M = 25;
function locHeading(value) { const n = locNum(value); return n !== null && n > 0 && n <= 360 ? n : null; }
function locBearing(a, b) {
  const rad = (d) => (d * Math.PI) / 180, dLon = rad(b.lon - a.lon);
  const y = Math.sin(dLon) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
/* One new reading: `track` is { anchor, heading } from the readings before it (or null). */
function locStep(track, coord, attr) {
  if (attr !== null && attr !== undefined) return { anchor: coord, heading: attr };
  if (!track || !track.anchor) return { anchor: coord, heading: track ? track.heading : null };
  if (locDistance(track.anchor, coord) < LOCATION_TURN_M) return track;
  return { anchor: coord, heading: locBearing(track.anchor, coord) };
}
/* The direction of a car that is already parked, from its own recorded positions (oldest first). */
function locHistoryHeading(rows) {
  let track = null;
  for (const row of rows || []) {
    const a = (row && (row.a || row.attributes)) || {}, at = locCoord(a.latitude, a.longitude);
    if (at) track = locStep(track, at, locHeading(a.heading));
  }
  return track ? track.heading : null;
}

/* Trackers that are never the car: another person, a phone, a watch or a tablet. */
const LOCATION_FOREIGN = /(phone|person|owner|user|watch|tablet|ipad|iphone|android|pixel|galaxy|spouse|family)/i;

/* Automatic discovery: a device_tracker of the same Home Assistant device as the car, or one with the vehicle
 * prefix. Several equally good candidates mean "ask the user": the card never guesses a tracker. */
function locEntityAuto(hass, c) {
  const reg = hass && hass.entities, states = (hass && hass.states) || {};
  if (!reg || !c) return "";
  const devices = new Set();
  for (const key of ["lock.doors", "sensor.battery_level", "sensor.remaining_range"]) {
    const id = typeof resolveId === "function" ? resolveId(hass, c, key) : "";
    const dev = id && reg[id] && reg[id].device_id;
    if (dev) devices.add(dev);
  }
  const prefix = (typeof effPrefix === "function" ? effPrefix(hass, c) : "") || c.prefix || "";
  const named = prefix ? `device_tracker.${prefix}_` : "";
  const rows = [];
  for (const [id, entry] of Object.entries(reg)) {
    if (!id.startsWith("device_tracker.") || !entry || entry.disabled_by || entry.hidden_by) continue;
    const sameDevice = !!entry.device_id && devices.has(entry.device_id), sameName = !!named && id.startsWith(named);
    if (!sameDevice && !sameName) continue;
    if (["mobile_app", "person"].includes(String(entry.platform || ""))) continue;
    const attrs = (states[id] && states[id].attributes) || {};
    const name = String(entry.name || attrs.friendly_name || id);
    if (LOCATION_FOREIGN.test(name) || LOCATION_FOREIGN.test(id)) continue;
    rows.push({ id, score: (sameDevice ? 2 : 0) + (sameName ? 2 : 0) + (attrs.latitude !== undefined && attrs.longitude !== undefined ? 1 : 0) });
  }
  if (!rows.length) return "";
  rows.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  /* Two equally good trackers: the choice is ambiguous, so discovery offers nothing and the user picks one. */
  if (rows.length > 1 && rows[1].score === rows[0].score) return "";
  return rows[0].id;
}

/* What the Location entity field accepts: a device_tracker that can carry a position (the car, a phone, any GPS unit).
 * Router and Bluetooth trackers only say home or away. A tracker that reports nothing yet is accepted. */
function locTracker(hass, id) {
  if (!/^device_tracker\.[a-z0-9_]+$/.test(String(id || ""))) return false;
  const st = hass && hass.states && hass.states[id];
  return !/^(router|bluetooth|bluetooth_le)$/.test(String((st && st.attributes && st.attributes.source_type) || ""));
}

/* A tracker of a phone that a person carries, not of a car: choosing one opens the "in the car" settings. OwnTracks and
 * GPSLogger also run on units that stay in a car and have no sensor for it, so they are used as they are. */
function locPhone(hass, id) { return /^(mobile_app|icloud|icloud3)$/.test(String((hass && hass.entities && hass.entities[id] && hass.entities[id].platform) || "")); }
/* What the lists offer: every device that gives a position now, whatever it is (phone, tablet, GPS unit), and the car's own
 * tracker also before it gives one. A device without a position is not offered. */
function locOffered(hass, id) {
  if (!locTracker(hass, id)) return false;
  const platform = (hass.entities && hass.entities[id] && hass.entities[id].platform) || "", a = (hass.states && hass.states[id] && hass.states[id].attributes) || {};
  return platform !== "deepal_companion" && (platform === "deepal" || !!locCoord(a.latitude, a.longitude));
}
/* What a phone's sensor can tell about being in a car, by the id the Companion app gives it. That id is the same in
 * every language and survives renaming; the name and the entity id do not (Android translates them). The entity id is
 * only used while the ids are not known. */
const PHONE_CAR_KINDS = [["audio", /_iphone-audio-output$/, /audio_output/], ["auto", /_android_auto$/, /android_auto/],
  ["bluetooth", /_bluetooth_connection$/, /bluetooth_connection/], ["wifi", /_(connectivity_b?ssid|wifi_b?connection|wifi_bssid)$/, /ssid|wi_?fi_connection/]];
function phoneCarKind(id, uid) {
  if (!/^(sensor|binary_sensor)\./.test(id)) return "";
  const hit = PHONE_CAR_KINDS.find(([, byUid, byId]) => (uid ? byUid.test(uid) : byId.test(id)));
  return hit ? hit[0] : "";
}
/* Values that never mean a car. */
const PHONE_NOT_CAR = /^(built-in.*|.*(headphones|airpods).*|receiver|speaker|not connected|off|unavailable|unknown|none|<.*>|\d+)$/i;
/* The usual "in the car" value: only CarPlay and Android Auto have one. */
function phoneCarDefault(kind) { return kind === "audio" ? "CarPlay" : kind === "auto" ? "on" : ""; }
function phoneSensors(hass, phone, uids) {
  const reg = (hass && hass.entities) || {}, device = reg[phone] && reg[phone].device_id;
  return Object.keys(reg).filter((id) => device && reg[id].device_id === device && !reg[id].disabled_by && phoneCarKind(id, uids && uids[id]));
}
/* Choosing a phone fills the rest: its CarPlay or Android Auto sensor. A sensor of this phone chosen before stays; a
 * sensor that is switched off (no state) is never picked. An empty value gets the usual one again. */
function phoneCarSetup(hass, phone, c, uids) {
  const own = phoneSensors(hass, phone, uids).filter((id) => hass.states && hass.states[id]);
  if (c && own.includes(c.phone_car_sensor)) {
    const usual = c.phone_car_value ? "" : phoneCarDefault(phoneCarKind(c.phone_car_sensor, uids && uids[c.phone_car_sensor]));
    return { phone_tracker: phone, ...(usual ? { phone_car_value: usual } : {}) };
  }
  const of = (kind) => own.find((id) => phoneCarKind(id, uids && uids[id]) === kind);
  const sensor = of("audio") || of("auto") || "";
  return { phone_tracker: phone, phone_car_sensor: sensor, phone_car_value: phoneCarDefault(sensor && phoneCarKind(sensor, uids && uids[sensor])) };
}

/* The phone in use for this car, or the one just chosen here; "" when another tracker is used here. */
function phoneInUse(hass, c) {
  const own = String((c && c.location_entity) || ""), phone = locPhone(hass, own);
  return phone || !own || ((hass && hass.entities && hass.entities[own]) || {}).platform === "deepal" ? (c && c.phone_tracker) || (phone ? own : "") : "";
}
const PHONE_OFF = { phone_tracker: "", phone_car_sensor: "", phone_car_value: "" };
/* Automatic uses the car and, while it gives no position, the phone chosen under it. Choosing the car's own tracker
 * means only the car: it switches the phone off, for every profile. Another GPS unit is the choice of this profile only. */
function phoneOff(hass, c, id) {
  const car = !!id && ((hass && hass.entities && hass.entities[id]) || {}).platform === "deepal";
  return car && c && (c.phone_tracker || c.phone_car_sensor || c.phone_car_value) ? { ...PHONE_OFF } : {};
}

/* The entity in use: the one the user chose, otherwise the discovered one. */
function locEntity(hass, c) {
  const manual = String((c && c.location_entity) || "").trim();
  const kept = locPhoneEntity(hass, c), phone = !!manual && locPhone(hass, manual);
  /* The position kept from the phone already copies the car's own tracker, so it also replaces that one. Another tracker
   * the user chose stays, but never the phone's own: it follows the person around, also while the setup is not complete. */
  if (kept && (!manual || phone || (hass.entities[manual] || {}).platform === "deepal")) return kept;
  return phone || !manual ? locEntityAuto(hass, c) : manual;
}

/* The tracker the integration keeps once the three phone settings are chosen; "" without them. With several cars the
 * device says whose it is (its identifier holds the vehicle id); when that is not known only a single one is used. */
function locPhoneEntity(hass, c) {
  if (!phoneReady(c)) return "";
  const found = Object.entries((hass && hass.entities) || {})
    .filter(([id, entry]) => id.startsWith("device_tracker.") && entry && entry.platform === "deepal_companion" && !entry.disabled_by);
  const vehicle = c.capability && c.capability.vehicle, ids = ([, entry]) => ((hass.devices && hass.devices[entry.device_id]) || {}).identifiers;
  const own = vehicle && found.every(ids) ? found.filter((row) => ids(row).some((id) => id[0] === "deepal_companion" && id[1] === vehicle)) : found;
  return own.length === 1 ? own[0][0] : "";
}
function phoneReady(c) { return !!(c && c.phone_car_sensor && c.phone_car_value && c.phone_tracker); }
/* Why a phone gives no position yet: "setup" (a choice is missing), "wait" (no drive yet) or "" (no phone is used). */
function phoneState(hass, c) {
  if (phoneReady(c)) return !c.location_entity || locPhone(hass, c.location_entity) || locEntity(hass, c) === locPhoneEntity(hass, c) ? "wait" : "";
  return phoneInUse(hass, c) ? "setup" : "";
}

/* Every zone of the home, with its coordinates, radius, name, icon and passive flag. */
function locZones(hass) {
  const states = (hass && hass.states) || null;
  if (!states) return [];
  const hit = LOCATION_ZONE_CACHE.get(states);
  if (hit) return hit;
  const out = [];
  for (const [id, st] of Object.entries(states)) {
    if (!id.startsWith("zone.")) continue;
    const a = (st && st.attributes) || {}, at = locCoord(a.latitude, a.longitude);
    if (!at) continue;
    const radius = locNum(a.radius);
    const name = String(a.friendly_name || id.slice(5));
    out.push({
      id, slug: id.slice(5), name, keys: [id.slice(5).toLowerCase(), locSlug(name), name.toLowerCase()],
      icon: locIcon(a.icon, ""), radius: radius !== null && radius >= 0 ? radius : 100,
      passive: a.passive === true, lat: at.lat, lon: at.lon,
    });
  }
  out.sort((a, b) => a.id.localeCompare(b.id));
  LOCATION_ZONE_CACHE.set(states, out);
  return out;
}

/* Distance in metres between two points (the same great-circle rule Home Assistant uses for zones). */
function locDistance(a, b) {
  const rad = (d) => (d * Math.PI) / 180, dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * LOCATION_EARTH_R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/* The home zone of Home Assistant (`zone.home`), when it has coordinates: the map's place of last resort.
 * It is never a vehicle position and never a zone the tracker reported; it only lets the map draw something
 * while the car has no fix. No home zone means no stand-in.
 */
function locHome(zones) { return (zones || []).find((z) => z.slug === "home") || null; }

/* The zone around a coordinate: the smallest one that contains it, then the name, so the answer is stable.
 * Active zones win; a passive zone is used only when no active zone contains the point. */
function locZoneAt(zones, coord) {
  if (!coord || !zones || !zones.length) return null;
  const inside = zones.filter((z) => locDistance(coord, z) <= z.radius);
  if (!inside.length) return null;
  const active = inside.filter((z) => !z.passive);
  const pool = active.length ? active : inside;
  pool.sort((a, b) => a.radius - b.radius || a.id.localeCompare(b.id));
  return pool[0];
}

/* The zone a tracker reports (Home Assistant puts the zone's key in the state, or "not_home" outside every zone).
 * The tracker's own state is authoritative: when it names a zone, that zone wins over a coordinate match, exactly
 * as it does in Home Assistant, so the two never disagree on screen. */
function locZoneNamed(zones, value) {
  const key = String(value || "").trim().toLowerCase();
  if (!key || ["unknown", "unavailable", "not_home", ""].includes(key)) return null;
  const bare = key.startsWith("zone.") ? key.slice(5) : key;
  return zones.find((z) => z.keys.includes(bare) || z.keys.includes(key)) || null;
}

/* The reading. `last` is the in-memory last known fix of this card (never written anywhere).
 * status: off (not enabled) · none (no entity) · missing (entity gone) · unavailable · unknown ·
 *         invalid (no usable coordinate pair) · ok (a real position) */
function locRead(hass, c, last) {
  const mode = locMode(c), hide = !!(c && c.location_hide === true);
  const model = { configured: !!(c && c.location_on), mode, hide, entity: "", status: "off", coord: null, zone: null, home: null, mapped: false,
    accuracy: null, heading: null, updated: null, observed: null, accuracyUnit: "m", lastKnown: null, phone: "" };
  if (!model.configured) return model;
  const entity = locEntity(hass, c);
  model.entity = entity;
  model.phone = phoneState(hass, c); // only shown while there is no position
  if (!entity) return { ...model, status: "none" };
  /* The home zone is read for every state: a tracker without a fix still gets a real map surface, and the
   * section never shows an empty box where the map should be. */
  const zones = locZones(hass), home = locHome(zones);
  const st = hass && hass.states && hass.states[entity];
  if (!st) return { ...model, status: "missing", home, lastKnown: locLastKnown(last, entity) };
  const state = String(st.state || "").toLowerCase(), a = st.attributes || {};
  const coord = locCoord(a.latitude, a.longitude);
  const accuracy = locNum(a.gps_accuracy);
  const observed = [a.last_seen, a.last_reported, a.gps_updated].map((v) => Date.parse(v)).find((t) => Number.isFinite(t));
  const base = { ...model, home, accuracy: accuracy !== null && accuracy >= 0 ? accuracy : null, heading: locHeading(a.heading),
    updated: Date.parse(st.last_updated) ? st.last_updated : null, observed: observed ? new Date(observed).toISOString() : null };
  if (state === "unavailable") {
    /* A zone name as the state is still a real reading: Home Assistant keeps it until the tracker reports again. */
    const zone = locZoneNamed(zones, state);
    return { ...base, status: "unavailable", zone, lastKnown: locLastKnown(last, entity) };
  }
  if (state === "unknown") return { ...base, status: "unknown", lastKnown: locLastKnown(last, entity) };
  /* The tracker's own state comes first: it is what Home Assistant shows everywhere else.
   * `not_home` is Home Assistant's own answer (the car is outside every zone), so the coordinates only place the
   * marker; they never turn Away into a zone the tracker did not report. A state that names no zone but is not
   * `not_home` (a place name from another integration) is the one case where the coordinates answer instead. */
  const reported = locZoneNamed(zones, state);
  const zone = reported || (state === "not_home" ? null : locZoneAt(zones, coord));
  if (!coord && !zone) return { ...base, status: "invalid" };
  return { ...base, status: "ok", coord, zone, mapped: !!coord };
}

/* The last known fix of this session only: nothing is written to disk, so a restart never invents a position. */
function locLastKnown(last, entity) {
  if (!last || last.entity !== entity || !last.coord) return null;
  return { coord: last.coord, at: last.at || null };
}

/* "just now", "5 min ago", "2 h ago", "3 d ago" from a moment in milliseconds. */
function locAgo(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "";
  const min = Math.round(ms / 60000);
  if (min < 1) return T("just now");
  if (min < 60) return T("{0} min ago", min);
  if (min < 1440) return T("{0} h ago", Math.floor(min / 60));
  return T("{0} d ago", Math.floor(min / 1440));
}

/* What the time of a reading measures (a GPS fix or the tracker's own update) and its accuracy, in one line. */
function locFix(m, now) {
  const when = m.observed || m.updated, age = when ? (now || Date.now()) - Date.parse(when) : NaN;
  const time = Number.isFinite(age) && age >= 0 ? T(m.observed ? "Last GPS fix" : "Last tracker update") + " · " + locAgo(age) : "";
  return [time, m.accuracy !== null ? `±${Math.round(m.accuracy)} ${m.accuracyUnit}` : ""].filter(Boolean).join(" · ");
}

/* What every surface shows: the name, the icon, the tone and the small second line.
 * Unknown, unavailable and missing readings never look like a position. */
function locView(m, now) {
  const at = now || Date.now();
  if (m.configured && m.status === "ok") {
    const zone = m.zone;
    const when = m.observed || m.updated, age = when ? at - Date.parse(when) : NaN;
    const fresh = Number.isFinite(age) ? locAgo(age) : "";
    return {
      text: zone ? zone.name : T("Away"),
      icon: locIcon(zone && zone.icon, "pin"),
      sub: m.mapped ? T("GPS available") : T("Map shows your home zone"), live: true, zone: !!zone, tone: "",
    };
  }
  if (m.configured && m.lastKnown) {
    return { text: T("Last known location"), icon: "pin", sub: T("Last reported location"), live: false, zone: false, tone: "" };
  }
  const text = m.status === "missing" ? T("Entity not found") : T("Location not available");
  return { text, icon: "pin", sub: locWhy(m), live: false, zone: false, tone: "muted" };
}
/* What to do, or wait for, while the car has no position. */
function locWhy(m) {
  if (m.phone === "setup") return T("Finish the phone choice in the settings");
  if (m.phone === "wait") return T("Appears after the next drive");
  return m.status === "none" ? T("Choose a location entity") : T("Waiting for vehicle GPS data");
}

/* A short key for the card's own render signature. Coordinates are hashed: the card never keeps them as text. */
function locSig(hass, c) {
  if (!c || !c.location_on) return "-";
  const m = locRead(hass, c);
  return [m.status, m.phone, m.entity, m.zone ? m.zone.id : "", m.coord ? hash32(`${m.coord.lat},${m.coord.lon}`) : "", m.observed || m.updated || "", m.accuracy === null ? "" : m.accuracy, m.heading === null ? "" : m.heading].join("|");
}

/* The Quick Action follows its own switch in every display mode, and "hide" like everything else. */
function locAction(hass, c) {
  if (!c || !c.location_on) return false;
  return locShown(locRead(hass, c));
}

/* The Popup Quick Action follows the same model as the map and the window. It never sends a command. */
function locActionView(hass, c) {
  const m = locRead(hass, c);
  const v = locView(m);
  return { icon: m.status === "ok" ? v.icon : "pin", text: v.text, ok: m.status === "ok" };
}
