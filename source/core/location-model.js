/* ───────────────────────── Vehicle location model ─────────────────────────
 * One model for every surface: the Embedded section, the Expandable row, the Popup Quick Action, the shared window
 * and the Control Center. It reads one Home Assistant device_tracker, checks the coordinates, resolves the Home
 * Assistant zone and says how old the reading is. It never renders, never polls, never stores and never sends
 * anything. The coordinates stay in the browser: no request, no log line, no file.
 * A missing, unknown or unavailable reading is a normal state, not an error. */
const LOCATION_MODES = ["embed", "expand", "popup", "hero", "trips"];
/* One zoom for every surface (the map card's default_zoom and the engine's own zoom). 15 showed about 1.3 km across
 * the 348 px hero, so a street name was unreadable; 16 shows about 650 m and keeps the car in its context. The modal is
 * large enough for 16 as well, so a marker never jumps when the window opens. */
const LOCATION_ZOOM = 16;
const LOCATION_EARTH_R = 6371000;
const LOCATION_ZONE_CACHE = new WeakMap();

/* The chosen display mode; Expandable is the default. */
function locMode(c) { return c && LOCATION_MODES.includes(c.location_mode) ? c.location_mode : "expand"; }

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

/* The entity in use: the one the user chose, otherwise the discovered one. */
function locEntity(hass, c) {
  const manual = String((c && c.location_entity) || "").trim();
  return manual || locEntityAuto(hass, c);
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
    accuracy: null, heading: null, updated: null, observed: null, accuracyUnit: "m", lastKnown: null };
  if (!model.configured) return model;
  const entity = locEntity(hass, c);
  model.entity = entity;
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
  return { text, icon: "pin", sub: m.status === "none" ? T("Choose a location entity") : T("Waiting for vehicle GPS data"), live: false, zone: false, tone: "muted" };
}

/* A short key for the card's own render signature. Coordinates are hashed: the card never keeps them as text. */
function locSig(hass, c) {
  if (!c || !c.location_on) return "-";
  const m = locRead(hass, c);
  return [m.status, m.entity, m.zone ? m.zone.id : "", m.coord ? hash32(`${m.coord.lat},${m.coord.lon}`) : "", m.observed || m.updated || "", m.accuracy === null ? "" : m.accuracy, m.heading === null ? "" : m.heading].join("|");
}

/* The Quick Action is shown only in Popup mode, and only when it has something to say (or hiding is off). */
function locAction(hass, c) {
  if (!c || !c.location_on) return false;
  if (locMode(c) === "trips") return true; // its window has the trips also for a car without a position
  const m = locRead(hass, c);
  return m.status === "ok" || c.location_hide !== true;
}

/* The Popup Quick Action follows the same model as the map and the window. It never sends a command. */
function locActionView(hass, c) {
  const m = locRead(hass, c);
  const v = locView(m);
  return { icon: m.status === "ok" ? v.icon : "pin", text: v.text, ok: m.status === "ok" };
}
