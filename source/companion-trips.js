/* ───────────────────────── Map & Trips ─────────────────────────
 * The strip on the card (location_mode "trips"), the window "Now / Trips" and the window of one trip.
 * The backend works the trips out (trips.py); here they are only asked for, shown and formatted. The maps are the ones of
 * companion-location.js, so there is no second map code. Nothing here sends a command to the car.
 * Requests: the strip asks for one summary (trips_today). It is asked again when the odometer, the power status, the day or the
 * backend's revision changes, never by a timer of its own. Days, lines and the position switch are read only while the window is open.
 * Privacy: positions live in memory while the window is open. They are never in a text, a title, a log line, an error or
 * storage; the only address that carries one is the directions link, made at the moment it is tapped. */
const TRIP_TONES = ["--series-free", "--series-drive", "--series-unpriced", "--series-fuel"];
const TRIP_SOON_MS = 15000, TRIP_AGAIN_MS = 60000, TRIP_RUN_MS = 120000, TRIP_SETTLE_MS = 180000; /* the backend reuses a result for 15 s; the last metres reach the archive a little later than the card */
const TRIP_MAX_DAYS = 366, TRIP_STEP_DAYS = 30; /* the backend answers at most one year; a long list grows by this many days */
const TRIP_LINE_POINTS = 500; /* enough for a phone; the line keeps its first and last point */
const TRIP_DRAWING = '<svg viewBox="0 0 92 64" aria-hidden="true"><path class="rail" d="M12 52h68M12 12h68"/><path class="run" d="M18 46C36 46 32 32 46 32S58 18 74 18"/><circle class="stop" cx="18" cy="46" r="5"/><circle class="end" cx="74" cy="18" r="6"/></svg>';

/* whose positions a line holds (line_from): name, icon and tone. A line saved before the source was kept has none. */
const TRIP_FROM = { car: ["Car GPS", "carside", "ok"], phone: ["Phone GPS", "phone", "info"], both: ["Car and phone GPS", "pin", "info"] };

const TRIP_EVENTS = ["click", "change", "keydown"];

/* Choosing the strip puts it under the vehicle image, unless the user has already given the location section a place of its own. */
function tripsPlace(order) {
  const list = Array.isArray(order) ? [...order] : [], at = list.indexOf("location");
  if (at < 1 || list[at - 1] !== "stats" || !list.includes("status")) return {};
  list.splice(at, 1); list.splice(list.indexOf("status") + 1, 0, "location");
  return { order: list };
}

/* ── texts: pure functions of what the backend said ──
 * Every text here is translated once, by T. data-ha-name keeps the card's text watcher out, which would translate the name of a
 * zone ("Home") or a word of a translation again. */
const tripKnown = (v) => typeof v === "number" && Number.isFinite(v);
/* whole calendar days between two days, and the day n days after one */
const tripDays = (from, to) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 864e5);
const tripShift = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
/* the first day of the month n months after the one of this day */
const tripMonth = (iso, n = 0) => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);
const tripLower = (text) => (text ? text.charAt(0).toLowerCase() + text.slice(1) : "");
function tripText(hass, unit) {
  const F = haFmt(hass), U = haUnits(hass, unit), dash = "—";
  /* a calendar day has no time zone: its weekday is read at noon UTC, through the same shared formatter */
  const Fday = haFmt({ ...hass, locale: { ...(hass?.locale || {}), time_zone: "UTC" } }), noon = (iso) => Date.parse(iso + "T12:00:00Z");
  const x = {
    F, U,
    dist(km) { if (!tripKnown(km)) return dash; const v = km * U.k; return F.num(v, v < 100 ? 1 : 0, 0) + "\u00a0" + U.d; },
    speed: (kmh) => (tripKnown(kmh) ? F.num(kmh * U.k, 0) + " " + U.t("km/h") : dash),
    /* the averages the backend gave this trip, as [figure, unit]: electricity, petrol, both or none */
    averages: (trip) => [[trip.kwh_per_100km, "kWh"], [trip.l_per_100km, "L"]].filter(([v]) => tripKnown(v)).map(([v, name]) => ["≈ " + F.num(v / U.k, 1, 1), name + "/" + U.per]),
    span(seconds) {
      if (!tripKnown(seconds) || seconds < 0) return dash;
      const min = Math.max(1, Math.round(seconds / 60));
      if (min < 60) return T(min === 1 ? "{0} minute" : "{0} minutes", min);
      if (min >= 1440) { const d = Math.floor(min / 1440); return T(d === 1 ? "{0} day" : "{0} days", F.num(d)); }
      const h = Math.floor(min / 60), m = min % 60;
      if (!m) return T(h === 1 ? "{0} hour" : "{0} hours", h);
      return T(h === 1 ? (m === 1 ? "{0} hour and {1} minute" : "{0} hour and {1} minutes") : m === 1 ? "{0} hours and {1} minute" : "{0} hours and {1} minutes", h, m);
    },
    /* the same, short enough for a tile: "31 minutes", "1:12 hours" */
    tile(seconds) {
      if (!tripKnown(seconds) || seconds < 0) return dash;
      const min = Math.max(1, Math.round(seconds / 60));
      return min < 60 ? x.span(seconds) : T(min === 60 ? "{0} hour" : "{0} hours", KIT.length(min, ["", "", ""]).value);
    },
    /* "8:05 to 8:36". A time the car did not report itself is marked: the start was before it, the end is about it. */
    when(trip) {
      const at = (t) => F.hm(t * 1000), from = trip.start_exact === false ? T("Before {0}", at(trip.start)) : at(trip.start);
      if (trip.running || !tripKnown(trip.end)) return T("{0}, on the way", from);
      const to = trip.end_exact === false ? T("about {0}", at(trip.end)) : at(trip.end);
      return T(F.dm(trip.start * 1000) !== F.dm(trip.end * 1000) ? "{0} to {1} the next day" : "{0} to {1}", from, to);
    },
    since: (trip) => T(trip.start_exact === false ? "Since before {0}" : "Since {0}", F.hm(trip.start * 1000)),
    levels(trip) {
      const a = trip.battery_start, b = trip.battery_end, n = (v) => (tripKnown(v) ? F.num(v, 0) : dash);
      return !tripKnown(a) && !tripKnown(b) ? "" : n(a) === n(b) ? n(a) : n(a) + " → " + n(b);
    },
    line(trip) {
      const level = x.levels(trip);
      return [x.dist(trip.km), level ? T("battery {0}%", level) : "", trip.fuel_used > 0 ? T("{0} L petrol", F.num(trip.fuel_used, 1)) : "", trip.gap ? T("partly recorded") : ""].filter(Boolean).join(", ");
    },
    count: (n, km) => (n ? T(n === 1 ? "{0} trip" : "{0} trips", F.num(n)) + ", " + x.dist(km) : T("No trips")),
    today: () => F.dayIso(Date.now()),
    dayOf: (trip) => F.dayIso(trip.start * 1000),
    day(iso) {
      const now = x.today(), back = tripDays(iso, now);
      return back === 0 ? T("Today") : back === 1 ? T("Yesterday") : F.dateLabel(iso, { weekday: "short", year: iso.slice(0, 4) !== now.slice(0, 4) });
    },
    /* the first day of this day's week, as chosen in Home Assistant (also in the Energy window and the Control Center) */
    week: (iso) => tripShift(iso, -F.weekOffset((new Date(noon(iso)).getUTCDay() + 6) % 7)),
    month: (iso) => Fday.monthYear(noon(iso)),
    span2: (from, to) => { const year = from.slice(0, 4) !== to.slice(0, 4) || to.slice(0, 4) !== x.today().slice(0, 4); return F.dateLabel(from, { year }) + " – " + F.dateLabel(to, { year }); },
    weekday: (iso, long) => (long ? Fday.weekdayLong(noon(iso)) : Fday.weekdayShort(noon(iso))),
  };
  return x;
}
/* One month to choose days from, for Map & Trips (from and to) and Car logs (one day). It is the window's own and not a native
   date field, because an iPhone or iPad turns that into a full-screen calendar when the window repaints, and it takes one day only. */
function tripCalendar(x, { month: first, at, from, to = from, today, min = "", hint = "", bad = false, end = "" }) {
  const row = x.week(first), lead = tripDays(row, first), here = Array.from({ length: tripDays(first, tripMonth(first, 1)) }, (_, i) => tripShift(first, i)), off = (iso) => iso > today || iso < min;
  const stop = here.includes(at) && !off(at) ? at : here.includes(from) ? from : here.find((iso) => !off(iso)); /* one stop for the Tab key; the arrow keys do the rest */
  const cells = here.map((iso, i) => {
    const edge = iso === from || iso === to;
    return `<button type="button" data-tr="pick" data-v="${iso}"${i || !lead ? "" : ` style="grid-column:${lead + 1}"`} aria-pressed="${iso >= from && iso <= to}"${edge ? " data-edge" : ""}${iso === today ? ' aria-current="date"' : ""} tabindex="${iso === stop ? 0 : -1}" aria-label="${esc(x.F.dateLabel(iso, { weekday: "long", month: "long", year: true }))}"${off(iso) ? " disabled" : ""}><span>${esc(x.F.num(i + 1, 0))}</span></button>`;
  }).join("");
  return `<div class="dk-card tr-month" role="group" aria-label="${esc(T("Choose dates"))}">`
    + KIT.period({ title: x.month(first), labels: { prev: T("Previous month"), next: T("Next month") }, prev: { "data-tr": "month", "data-v": "-1", disabled: !!min && first <= min }, next: { "data-tr": "month", "data-v": "1", disabled: tripMonth(first, 1) > today } })
    + (hint ? `<p class="tr-hint" role="status"${bad ? " data-bad" : ""}>${esc(T(hint))}</p>` : "")
    + `<div class="tr-grid">${Array.from({ length: 7 }, (_, i) => `<small aria-hidden="true">${esc(x.weekday(tripShift(row, i)))}</small>`).join("")}${cells}</div>${end}</div>`;
}
/* The backend's points for the map: usable pairs only, thinned evenly, with the last one kept. */
function tripPoints(line) {
  const all = (Array.isArray(line) ? line : []).map((p) => { const at = locCoord(p[1], p[2]); return at && { at: [at.lat, at.lon], t: p[0] * 1000 }; }).filter(Boolean);
  const step = Math.ceil(all.length / TRIP_LINE_POINTS);
  return step > 1 ? all.filter((_, i) => i % step === 0 || i === all.length - 1) : all;
}
/* Directions open the maps app of the device: Apple's on an iPhone, iPad or Mac, Google's address elsewhere (an Android phone
   opens it in the app that handles it). */
function tripDirections(coord, agent) {
  return /iPhone|iPad|iPod|Macintosh/.test(agent || "") ? `https://maps.apple.com/?daddr=${coord.lat},${coord.lon}&dirflg=d` : `https://www.google.com/maps/dir/?api=1&destination=${coord.lat},${coord.lon}`;
}

class CompanionTrips {
  constructor(deps) {
    this.d = deps; this.node = null; this.win = null; this.box = null; this.gen = 0; this.key = ""; this.forget();
    this.map = new CompanionLocationPart({ el: () => null, config: deps.config, hass: deps.hass, preview: deps.preview, dark: deps.dark, force: () => this.paint() });
    this.onBox = (event) => (event.type === "keydown" ? this.keys(event) : this.act(event));
  }
  /* A choice in the card's location settings; nobody's card gets it by itself. */
  on() { const c = this.d.config(); return this.d.strip !== false && !!c && !!c.location_on && locMode(c) === "trips" && !(c.hidden || []).includes("location") && locShown(this.place()); }
  /* The control button "Trips": the distance of today. It needs no position and no display mode, only the Companion backend. */
  offered() { return this.d.preview() || this.d.ready(); }
  shown() { const c = this.d.config(); return this.d.strip !== false && !!c && (c.buttons || []).includes("trips") && !(c.buttons_hidden || []).includes("trips"); }
  button() {
    const t = this.d.preview() ? this.demo() : this.today, x = t?.trips ? this.x() : null;
    return { icon: "trip", sub: t ? (!t.available ? "unavailable" : x ? x.dist(t.km) : T("No trips")) : this.error ? "unavailable" : "--", tripsheet: true, disabled: !this.offered() };
  }
  place() { return locRead(this.d.hass(), this.d.config()); }
  x() { return tripText(this.d.hass(), this.d.unit()); }
  placeName(m) { return m.status === "ok" && m.zone ? m.zone.name : T("Parked"); }

  /* ── life cycle: update runs after every render of the card ── */
  update() {
    if (!this.d.config() || !this.d.hass() || !this.d.el() || !this.d.connected()) { this.destroy(); return; }
    if (!this.d.isOpen()) this.closed(); else if (!this.win) this.sheet(this.d.el().box);
    if (this.on() || this.win || this.shown()) this.sync();
    if (this.on()) this.strip(); else this.dropStrip();
  }
  dropStrip() {
    if (!this.node) return;
    const host = this.node.querySelector("[data-loc-map]"); if (host) this.map.drop(host);
    this.node.remove(); this.node = null; this.thumbAt = "";
  }
  /* The window closed: its answers that are still on the way are thrown away, and the positions with them. */
  closed() { if (!this.win) return; this.win.gone = true; this.dropMap(); this.win = null; this.view = null; }
  forget() { this.gen++; this.busy = false; this.today = null; this.error = ""; this.at = 0; this.due = false; this.until = 0; }
  destroy() {
    this.closed(); this.dropStrip(); this.forget(); this.key = ""; this.map.destroy();
    if (this.box) { for (const type of TRIP_EVENTS) this.box.removeEventListener(type, this.onBox); this.box = null; }
  }

  /* ── the summary ── */
  sync() {
    if (this.d.preview() || !this.d.ready()) return;
    const now = Date.now(), owner = this.d.vehicleId();
    if (owner !== this.owner) { this.owner = owner; this.forget(); this.key = ""; }
    const key = [this.d.revision(), this.d.state("sensor.total_odometer"), this.d.state("sensor.power_status"), haDayIso(now, this.d.hass())].join("|");
    if (key !== this.key) { this.key = key; this.due = true; this.until = now + TRIP_SETTLE_MS; }
    if (this.busy) return;
    const since = now - this.at;
    if (!this.at || (this.due && since >= TRIP_SOON_MS) || ((now < this.until || this.error) && since >= TRIP_AGAIN_MS) || (this.today?.running && since >= TRIP_RUN_MS)) this.load();
  }
  async load() {
    const gen = this.gen; this.busy = true; this.due = false; this.at = Date.now();
    try { const answer = await this.d.request("trips_today", {}); if (gen !== this.gen) return; this.today = answer; this.error = ""; }
    catch (error) { if (gen !== this.gen) return; this.error = this.say(error); }
    this.busy = false; this.paint();
    const face = JSON.stringify(this.button()); if (face !== this.face) { this.face = face; if (this.shown()) this.d.force(); }
    if (this.win) { if (!(this.win.pick?.to < this.x().today())) this.loadList(true); if (this.win.id) this.loadTrip(true); }
  }
  /* An answer in words. An older backend does not know these operations yet: that is a restart, not a failure. */
  say(error) {
    const text = String(error?.message || "");
    return /unknown companion operation/i.test(text) ? T("Restart Home Assistant to load the updated Companion backend, then try again.") : tError(text) || T("Trips could not be loaded.");
  }

  /* ── the strip ── */
  strip() {
    const el = this.d.el(), c = this.d.config(), m = this.place(), demo = this.d.preview();
    if (!this.node) {
      this.node = document.createElement("section"); this.node.className = "locsec"; this.node.dataset.trips = "";
      this.node.innerHTML = `<div class="trstrip"><span class="tr-thumb" aria-hidden="true" inert></span><span class="tr-tx" data-ha-name><b data-a></b><small data-b></small><small data-c></small></span>${KIT.chev()}<button type="button" class="tr-hit" data-tr-open></button></div>`;
      this.node.querySelector("[data-tr-open]").addEventListener("click", (event) => { event.stopPropagation(); if (!this.d.preview()) this.d.open(); });
    }
    if (this.node.parentNode !== el.card) { const foot = el.card.querySelector(":scope>.foot"); if (foot) foot.before(this.node); else el.card.append(this.node); }
    const order = String(Math.max(0, (c.order || []).indexOf("location"))); if (this.node.style.order !== order) this.node.style.order = order;
    const lines = this.stripText(m, demo ? this.demo() : this.today);
    ["a", "b", "c"].forEach((key, i) => this.map.text(this.node, `[data-${key}]`, lines[i]));
    const hit = this.node.querySelector(".tr-hit"), label = [T("Map & Trips"), ...lines].filter(Boolean).join(", ");
    if (hit.getAttribute("aria-label") !== label) hit.setAttribute("aria-label", label);
    /* the picture: the real map, small, when the car reports a place; otherwise a drawing that is clearly not a map */
    const box = this.node.querySelector(".tr-thumb"), kind = m.mapped && !demo ? "map" : "drawing";
    if (box.dataset.kind !== kind) {
      const old = box.querySelector("[data-loc-map]"); if (old) this.map.drop(old);
      box.dataset.kind = box.parentNode.dataset.kind = kind; this.thumbAt = ""; box.innerHTML = kind === "map" ? '<div class="loc-map" data-loc-map></div>' : TRIP_DRAWING;
    }
    if (kind === "map") {
      const host = box.querySelector("[data-loc-map]"), at = m.coord.lat + "," + m.coord.lon;
      this.map.mount(host, m);
      if (this.thumbAt !== at) { this.thumbAt = at; this.map.center(host); }
    }
  }
  stripText(m, t) {
    const x = this.x();
    if (!t) return [this.placeName(m), this.error ? T("Trips could not be loaded.") : T("Loading…"), ""];
    if (!t.available) return [this.placeName(m), T("No trips from this car"), ""];
    const today = t.trips ? T(t.trips === 1 ? "Today {0} trip, {1}" : "Today {0} trips, {1}", x.F.num(t.trips), x.dist(t.km)) : T("No trips today");
    if (t.running && t.last) return [T("On the road"), x.since(t.last), today];
    return [this.placeName(m), this.parked(t, "Here for {0}", "Here for about {0}"), today];
  }
  /* The car stands since its last trip ended; without a trip there is nothing to count from. */
  parked(t, exact, about) {
    const last = t?.last;
    return last && tripKnown(last.end) ? T(last.end_exact === false ? about : exact, this.x().span(Math.max(0, Date.now() / 1000 - last.end))) : "";
  }
  demo() { const now = Date.now() / 1000; return { available: true, trips: 3, km: 41.2, running: false, last: { start: now - 9200, end: now - 7800, end_exact: true, start_exact: true } }; }

  /* ── the window ── */
  sheet(box) {
    if (!this.d.connected()) return; /* a detached card asks nothing; update() opens the window again when it is back */
    if (this.box !== box) { this.box = box; for (const type of TRIP_EVENTS) box.addEventListener(type, this.onBox); }
    if (!this.win) {
      this.win = { tab: this.d.tab() || (this.place().mapped ? "now" : "trips"), day: this.x().today(), sel: "", pick: null, cal: null, step: "", more: 1, list: null, error: "", pos: null, id: null, trip: null, tripError: "", lines: new Map(), full: false, seq: 0, tripSeq: 0, reading: 0, shape: "" };
      this.loadList(false); this.loadPositions();
    }
    const w = this.win, id = this.d.trip();
    const from = id ? "" : w.id; /* back from a trip: the keyboard returns to its row */
    if (id !== w.id) { w.id = id; w.trip = id ? this.row(id) : null; w.tripError = ""; w.full = false; if (id) this.loadTrip(false); }
    this.paintSheet();
    if (from) requestAnimationFrame(() => { if (this.win === w && !w.id) this.box?.querySelector(`[data-tr=trip][data-id=${JSON.stringify(from)}]`)?.focus({ preventScroll: true }); });
  }
  row(id) { return (this.win.list?.rows || []).find((r) => r.id === id) || (this.today?.last?.id === id ? this.today.last : null); }
  /* A map belongs to a car that shows its place, or that has saved lines. Every other car gets the week without a map. */
  mapped(m) { const w = this.win; return m.mapped || !!(w.pos && (w.pos.reports || w.pos.saved)) || !!this.today?.last?.has_line || !!w.list?.rows.some((r) => r.has_line); }
  /* Now and Trips: for a car with a map, and for everyone who turned Map & Trips on. The Trips button also works without it. */
  tabs(m) { return m.configured || this.mapped(m); }
  range() {
    const x = this.x(), w = this.win;
    if (w.pick) { const at = Date.now(), now = x.today(); return { days: true, key: "days " + w.pick.from + " " + w.pick.to, start: x.F.dayStart(at, tripDays(now, w.pick.from)) / 1000, end: x.F.dayStart(at, tripDays(now, w.pick.to) + 1) / 1000 }; }
    const week = !this.mapped(this.place()), first = week ? x.week(w.day) : w.day, back = tripDays(x.today(), first), now = Date.now();
    return { week, key: (week ? "week " : "day ") + first, start: x.F.dayStart(now, back) / 1000, end: x.F.dayStart(now, back + (week ? 7 : 1)) / 1000 };
  }
  async loadList(quiet) {
    const w = this.win, r = this.range(), seq = ++w.seq;
    w.span = r.key; if (!quiet) { w.list = null; w.step = ""; w.error = ""; this.paint(); }
    try {
      const list = await this.d.request("trips_list", { start_time: r.start, end_time: r.end });
      if (w.gone || seq !== w.seq) return;
      w.list = list; w.error = "";
    } catch (error) { if (w.gone || seq !== w.seq) return; if (!quiet || !w.list) { w.list = null; w.error = this.say(error); } }
    this.paint(); this.loadLines();
  }
  /* The lines of the day that is shown, one after the other; a trip that is still running is read again. */
  async loadLines() {
    const w = this.win, seq = w.seq;
    if (!w.list || w.tab !== "trips" || w.reading === seq || this.range().week || w.pick) return;
    w.reading = seq;
    for (const r of w.list.rows) {
      if (!r.has_line || (w.lines.has(r.id) && !r.running)) continue;
      let line = null;
      try { line = tripPoints((await this.d.request("trips_get", { id: r.id })).line); } catch (_) { /* the row stays without its line */ }
      if (w.gone) return;
      if (line || !w.lines.has(r.id)) w.lines.set(r.id, line || []);
      if (seq !== w.seq) return;
      this.paint();
    }
    w.reading = 0;
  }
  async loadTrip(quiet) {
    const w = this.win, id = w.id, seq = ++w.tripSeq;
    if (!quiet) w.tripError = "";
    try {
      const answer = await this.d.request("trips_get", { id });
      if (w.gone || seq !== w.tripSeq || id !== w.id) return;
      w.trip = answer.trip; w.hasFuel = answer.has_fuel; w.lines.set(id, tripPoints(answer.line)); w.tripError = "";
    } catch (error) { if (w.gone || seq !== w.tripSeq || id !== w.id) return; if (!quiet) w.tripError = this.say(error); }
    this.paint();
  }
  async loadPositions() {
    const w = this.win;
    try { const pos = await this.d.request("trips_positions_get", {}); if (w.gone) return; w.pos = pos; } catch (_) { return; } /* no switch then; the trips say what is wrong */
    if (w.span !== this.range().key) this.loadList(false); else this.paint(); /* the car turned out to have saved lines: the day replaces the week */
  }

  /* ── painting ── */
  paint() { if (!this.d.connected()) return; if (this.on()) this.strip(); if (this.win && this.box && this.d.isOpen()) this.paintSheet(); }
  dropMap() { const host = this.box?.querySelector("[data-s=map] [data-loc-map]"); if (host) this.map.drop(host); }
  paintSheet() {
    const box = this.box, w = this.win, m = this.place(), x = this.x(), mapped = this.mapped(m), body = box.querySelector("[data-tr-body]");
    const tabs = this.tabs(m), shape = w.id ? "one" : tabs && w.tab === "now" ? "now" : mapped ? "trips" : "week", seen = body ? w.shape : "";
    if (seen !== shape) {
      if (body && seen && seen !== "one") w.scroll = { shape: seen, top: body.scrollTop };
      this.dropMap(); this.view = null; w.shape = shape;
      /* a host with its own header (the Control Center) gets the title there */
      const head = this.d.head ? "" : w.id ? sheetHd("trip", T("Trip"), " ") : sheetHd(tabs ? "pin" : "trip", T(tabs ? "Map & Trips" : "Trips"), this.d.vehicle());
      box.innerHTML = `${this.d.head ? `<style>${TRIP_HOST_CSS}</style>` : head}<div class="msbody dk" data-tr-body data-ha-name><div data-s="top"></div><div data-s="map"></div><div data-s="rows"></div></div>`;
    }
    const part = shape === "one" ? this.oneParts(m, x) : shape === "now" ? this.nowParts(m, x) : this.dayParts(m, x, shape === "week");
    if (w.id) { const sub = w.trip ? x.day(x.dayOf(w.trip)) + ", " + tripLower(x.when(w.trip)) : ""; if (this.d.head) this.d.head(sub); else this.map.text(box, ".hd .ver", sub); }
    this.put("top", (tabs && !w.id ? KIT.seg({ items: [["now", T("Now")], ["trips", T("Trips")]], value: w.tab, tabs: true, label: T("Map & Trips"), extra: { "data-tr": "tab" } }) : "") + (part.top || ""));
    this.put("rows", part.rows);
    this.paintMap(m, part.map);
    if (seen !== shape && w.scroll?.shape === shape) box.querySelector("[data-tr-body]").scrollTop = w.scroll.top;
  }
  /* Only what changed is written, and the control that had the focus gets it back. */
  put(name, html) {
    const slot = this.box.querySelector(`[data-s=${name}]`); if (slot._html === html) return;
    const active = this.box.getRootNode().activeElement;
    const keep = active && slot.contains(active) ? ["tr", "v", "id"].map((k) => (active.dataset[k] === undefined ? "" : `[data-${k}=${JSON.stringify(active.dataset[k])}]`)).join("") : "";
    slot._html = html; slot.innerHTML = html;
    if (!keep) return;
    let back = slot.querySelector(keep) || slot.querySelector("[data-tr=cal]"); /* the calendar closed: back to its button */
    if (back?.disabled) back = back.closest(".dk-period")?.querySelector("button:not(:disabled)"); /* the last arrow that way: on to the other one */
    back?.focus({ preventScroll: true });
  }
  /* part: null = no map, "wait" = a line is on its way, { note } = words in its place, { view } = lines, {} = the car */
  paintMap(m, part) {
    const slot = this.box.querySelector("[data-s=map]"), big = this.win.full;
    if (!part) { if (slot.firstChild) { this.dropMap(); slot.innerHTML = ""; } return; }
    if (!slot.firstChild) slot.innerHTML = `<div class="tr-map"><div class="loc-map" data-loc-map></div><div class="tr-fab"><button type="button" data-tr="center" aria-label="${esc(T("Center the map"))}" title="${esc(T("Center the map"))}">${ico("pin")}</button><button type="button" data-tr="full"></button></div></div>`;
    const frame = slot.firstChild, host = frame.querySelector("[data-loc-map]"), full = frame.querySelector("[data-tr=full]"), label = T(big ? "Smaller map" : "Larger map");
    frame.toggleAttribute("data-full", big);
    if (full.title !== label) { full.title = label; full.setAttribute("aria-label", label); full.innerHTML = ico(big ? "close" : "expand"); }
    if (part === "wait" || part.note) { this.dropMap(); this.view = null; this.map.note(host, part.note || T("Loading…")); return; }
    this.map.track(m);
    this.map.mountHost(host, m, part.view && this.lines(part.view, host));
  }
  /* What the map draws for some trips. lines: [{ trip, tone, points }]; car: the car stands on it; ends: a mark where the last trip ended. */
  lines({ lines, car, ends }, host) {
    const x = this.x(), tones = lines.map((l) => this.tone(host, l.tone)), names = lines.map((l) => x.when(l.trip));
    const sig = JSON.stringify([lines.map((l, i) => [l.trip.id, l.points.length, l.points.at(-1).t, tones[i], names[i]]), !!car, !!ends]);
    if (this.view?.sig === sig) return this.view;
    const paper = this.tone(host, "--card-background-color"), mark = (id, at, edge, fill) => {
      const element = document.createElement("div");
      element.style.cssText = `box-sizing:border-box;width:18px;height:18px;border-radius:50%;pointer-events:none;border:4px solid ${edge};background:${fill}`;
      return { id, location: at, element, elementSize: [18, 18] };
    };
    const end = lines.length - 1, marks = [mark("deepal-start", lines[0].points[0].at, tones[0], paper)];
    if (ends) marks.push(mark("deepal-end", lines[end].points.at(-1).at, paper, tones[end]));
    return (this.view = { sig, fit: lines.map((l) => l.trip.id).join("|"), car: !!car, marks, bounds: lines.flatMap((l) => l.points.map((p) => p.at)),
      paths: lines.map((l, i) => ({ points: l.points.map((p) => ({ point: p.at, timestamp: new Date(p.t) })), color: tones[i], name: names[i] })) });
  }
  /* A map engine needs a finished colour, not a token. */
  tone(host, name) { const probe = document.createElement("i"); probe.style.color = `var(${name})`; host.append(probe); const colour = getComputedStyle(probe).color; probe.remove(); return colour; }
  middle(text) { return KIT.note(text, { "data-center": true }); }
  fault(text) { return KIT.box(text, { icon: ico("alert"), attrs: { role: "status" } }) + KIT.go(T("Try again"), { quiet: true, attrs: { "data-tr": "retry" } }); }
  wait() { return `<div class="tr-wait">${loaderHtml("trip")}</div>`; }
  openRow(trip, x, tone) {
    const [use] = x.averages(trip), from = TRIP_FROM[trip.line_from];
    return `<button type="button" class="dk-row" data-tr="trip" data-id="${esc(trip.id)}"><span class="tr-ln" style="--t:var(${tone})" aria-hidden="true"></span><span class="dk-x">${esc(x.when(trip))}<small>${esc(x.line(trip))}</small></span>`
      + `<span class="tr-avg">${use ? `<b>${esc(use[0])}</b> <small>${esc(use[1])}</small>` : "<b>—</b>"}</span>${from ? KIT.icon(ico(from[1]), from[2]) + `<span class="dk-sr">${esc(T(from[0]))}</span>` : ""}${KIT.chev()}</button>`;
  }
  /* Whose GPS drew the line of this trip. */
  from(trip) { const from = TRIP_FROM[trip.line_from]; return from ? KIT.chips([KIT.chip(T(from[0]), { icon: ico(from[1]), tone: from[2], strong: true })]) : ""; }
  /* What a trip used and its figures, the same under the map of the day and in the window of one trip. Every value is the backend's. */
  detail(t, x, hasFuel) {
    const a = t.battery_start, b = t.battery_end, uses = x.averages(t), level = (v) => (tripKnown(v) ? x.F.num(v, 0) + "%" : "—"), notes = [];
    const line = (icon, tone, name, value, more = "") => `<div class="tr-lv" data-dk="${tone}"><span>${ico(icon)}${esc(T(name))}</span><b>${esc(value)}</b>${more}</div>`;
    const bar = tripKnown(a) && tripKnown(b) ? `<div class="tr-lvbar" aria-hidden="true"><i style="width:${Math.min(a, b)}%"></i><i data-used style="width:${Math.abs(a - b)}%"></i></div>` : "";
    if (!uses.length && !t.running) notes.push(T("No average for this trip: it was too short, or a reading is missing."));
    if (t.gap) notes.push(T("A part of this trip was not recorded."));
    if (!t.running && !tripKnown(t.duration)) notes.push(T("The exact times are not known, so there is no duration."));
    return `<div class="dk-card tr-use"><div class="dk-hl"><h4 class="dk-title">${esc(T("Consumption"))}</h4>${uses.length ? `<small class="dk-note">${esc(T("Estimate"))}</small>` : ""}</div>`
      + (uses.length ? `<div class="tr-bigs">${uses.map(([value, unit]) => `<b class="dk-big">${esc(value)}<i> ${esc(unit)}</i></b>`).join("")}</div>` : "")
      + line("battery", "ok", "Battery", !tripKnown(a) && !tripKnown(b) ? "—" : level(a) === level(b) ? level(a) : level(a) + " → " + level(b), bar)
      + (hasFuel ? line("fuel", "fuel", "Petrol", !tripKnown(t.fuel_used) ? "—" : t.fuel_used > 0 ? x.F.num(t.fuel_used, 1) + " L" : T("None used")) : "")
      + `</div><div class="tr-three">${KIT.tile({ label: T("Distance"), text: x.dist(t.km) })}${KIT.tile({ label: T("Duration"), text: x.tile(t.duration) })}${KIT.tile({ label: T("Average speed"), text: x.speed(t.avg_speed_kmh) })}</div>`
      + (notes.length ? this.middle(notes.join(" ")) : "");
  }
  /* The line under the map: the whole day first, then its trips one by one, in the order they were driven. */
  walk(list, at, x) {
    const n = list.rows.length, trip = list.rows[at - 1];
    return `<div class="dk-card tr-walk">${KIT.period({ title: trip ? T("Trip {0} of {1}", x.F.num(at), x.F.num(n)) : T("Whole day"), sub: trip ? x.when(trip) : T("One by one with the arrows"), labels: { prev: T("Previous trip"), next: T("Next trip") },
      prev: { "data-tr": "walk", "data-v": "-1", disabled: !at }, next: { "data-tr": "walk", "data-v": "1", disabled: at === n } })}${trip ? this.from(trip) : ""}</div>`;
  }
  /* 0 = the whole day, else the place of the chosen trip. A trip that is gone from the list is the whole day again. */
  walked() { const w = this.win; return w.step && w.list ? w.list.rows.findIndex((r) => r.id === w.step) + 1 : 0; }

  nowParts(m, x) {
    const t = this.today, last = t?.last, rows = [], zone = m.status === "ok" && m.zone, moving = !!t?.running && !!last;
    const parked = zone ? this.parked(t, "Parked here for {0}", "Parked here for about {0}") : this.parked(t, "Here for {0}", "Here for about {0}");
    rows.push(moving ? KIT.row({ icon: ico("trip"), tone: "ok", title: T("On the road"), sub: x.since(last) })
      : KIT.row({ icon: ico(zone ? locIcon(m.zone.icon, "pin") : "pin"), tone: "ok", title: this.placeName(m), sub: parked || (t || this.error || !this.d.ready() ? "" : T("Loading…")) }));
    if (m.mapped) rows.push(KIT.row({ icon: ico("nav"), tone: "info", title: T("Directions to the car"), sub: T("Opens your maps app"), tag: "button", end: KIT.chev(), attrs: { "data-tr": "nav" } }));
    if (last) {
      const day = x.dayOf(last) === x.today() ? "" : x.day(x.dayOf(last)), text = moving ? x.line(last) : tripKnown(last.duration) ? T("{0} in {1}", x.dist(last.km), x.span(last.duration)) : x.dist(last.km);
      rows.push(KIT.row({ icon: ico("trip"), title: T(moving ? "This trip" : "Last trip"), sub: [day, text].filter(Boolean).join(", "), tag: "button", end: KIT.chev(), attrs: { "data-tr": "trip", "data-id": last.id } }));
    }
    if (this.d.canSettings?.()) rows.push(KIT.row({ icon: ico("sliders"), title: T("Map & Trips settings"), tag: "button", end: KIT.chev(), attrs: { "data-tr": "settings" } }));
    const fix = m.mapped ? locFix(m) : m.phone && m.status !== "ok" ? locWhy(m) : T(m.home ? "Map shows your home zone" : m.status === "none" ? "Choose a location entity" : "Location not available"), note = fix ? this.middle(fix) : "";
    return { map: m.mapped || m.home ? {} : null, rows: note + KIT.list(rows) + (this.error ? this.fault(this.error) : t && !t.available ? this.middle(x.U.t("The car does not report its kilometres, so there are no trips.")) : "") };
  }

  dayParts(m, x, week) {
    const w = this.win, list = w.list, today = x.today(), pick = w.pick, first = week ? x.week(w.day) : w.day, back = pick ? tripDays(pick.to, today) : week ? tripDays(first, x.week(today)) / 7 : tripDays(first, today);
    const title = pick ? x.span2(pick.from, pick.to) : !week ? x.day(first) : back === 0 ? T("This week") : back === 1 ? T("Last week") : x.F.dateLabel(first) + " – " + x.F.dateLabel(tripShift(first, 6));
    const labels = { ...(pick ? { prev: T("Previous period"), next: T("Next period") } : week ? { prev: T("Previous week"), next: T("Next week") } : { prev: T("Previous day"), next: T("Next day") }), calendar: T("Choose dates") };
    const top = KIT.period({ title, sub: list && list.available ? x.count(list.totals.trips, list.totals.km) : "", labels, prev: { "data-tr": "step", "data-v": "-1" }, next: { "data-tr": "step", "data-v": "1", disabled: back <= 0 },
      calendar: { "data-tr": "cal", "aria-expanded": String(!!w.cal) }, icon: ico("cal") }) + (w.cal ? this.calendar(x, today) : "");
    const settings = this.settings(week);
    if (w.error) return { top, map: null, rows: this.fault(w.error) + settings };
    if (!list) return { top, map: null, rows: this.wait() };
    if (!list.available) return { map: null, rows: this.middle(x.U.t("The car does not report its kilometres, so there are no trips.")) };
    if (pick) return { top, map: null, rows: this.days(x, list) + settings };
    if (week) return { top, map: null, rows: this.week(x, list, first, today) + settings };
    const tone = (i) => TRIP_TONES[i % TRIP_TONES.length], waiting = list.rows.some((r) => r.has_line && !w.lines.has(r.id));
    const drawn = list.rows.map((trip, i) => ({ trip, tone: tone(i), points: w.lines.get(trip.id) || [] })).filter((l) => l.trip.has_line && l.points.length > 1);
    const at = this.walked(), one = list.rows[at - 1], shown = one ? drawn.filter((l) => l.trip === one) : drawn, car = m.mapped && (one ? !!one.running : first === today);
    /* a trip without a line keeps the frame of the map, so the arrows stay under the finger */
    const map = !drawn.length ? (waiting ? "wait" : null) : shown.length ? { view: { lines: shown, car, ends: !car } } : one.has_line && !w.lines.has(one.id) ? "wait" : { note: T("No line was saved for this trip.") };
    if (one) return { top, map, rows: this.walk(list, at, x) + this.detail(one, x, list.has_fuel) };
    /* the list comes oldest first, which is also the order of the line colours; every list shows the latest trip on top */
    const rows = list.rows.length ? this.walk(list, 0, x) + KIT.list(list.rows.map((trip, i) => this.openRow(trip, x, tone(i))).reverse()) + (map ? "" : this.middle(T("No line was saved for these trips."))) : this.middle(T("No trips on this day"));
    return { top, map, rows: rows + settings };
  }
  /* The chosen dates: the newest day first, each with its trips. */
  days(x, list) {
    const by = new Map(); for (const trip of list.rows) { const iso = x.dayOf(trip); if (!by.has(iso)) by.set(iso, []); by.get(iso).push(trip); }
    const all = [...by.keys()].sort().reverse(), show = all.slice(0, this.win.more * TRIP_STEP_DAYS);
    if (!all.length) return this.middle(T("No trips in this period"));
    return show.map((iso) => KIT.label(x.day(iso), KIT.value(x.dist(list.day_totals?.[iso]?.km))) + KIT.list(by.get(iso).map((trip) => this.openRow(trip, x, "--cp-accent")).reverse())).join("")
      + (all.length > show.length ? KIT.go(T("Show more"), { quiet: true, attrs: { "data-tr": "more" } }) : "");
  }
  calendar(x, today) {
    const w = this.win, cal = w.cal, from = cal.from || w.pick?.from || w.sel || w.day, quick = (id, text) => `<button type="button" class="dk-go" data-quiet data-tr="quick" data-v="${id}"><span>${esc(T(text))}</span></button>`;
    return tripCalendar(x, { month: cal.month, at: cal.at, from, to: cal.from || w.pick?.to || from, today, bad: cal.bad,
      hint: cal.bad ? "Choose a period of up to 366 days" : cal.from ? "Choose the last day. For one day, choose it again." : "Choose the first day", end: `<div class="tr-quick">${quick("today", "Today")}${quick("d30", "Last 30 days")}</div>` });
  }
  /* A bar for each day and the trips of the chosen day. */
  week(x, list, first, today) {
    const w = this.win, days = Array.from({ length: 7 }, (_, i) => tripShift(first, i)), of = (iso) => list.day_totals?.[iso] || { trips: 0, km: 0 };
    const top = Math.max(1, ...days.map((iso) => of(iso).km)), driven = days.filter((iso) => of(iso).trips);
    const sel = days.includes(w.sel) ? w.sel : driven.at(-1) || (days.includes(today) ? today : days[6]);
    const bars = days.map((iso) => {
      const d = of(iso), v = d.km * x.U.k;
      return `<button type="button" data-tr="day" data-v="${iso}" aria-pressed="${iso === sel}" aria-label="${esc(x.weekday(iso, true) + ", " + x.count(d.trips, d.km))}"${iso > today ? " disabled" : ""}><span>${d.trips ? esc(v < 1 ? "<1" : x.F.num(v, 0)) : ""}</span><i style="height:${d.trips ? Math.max(6, Math.round(d.km / top * 66)) : 3}px"></i><span>${esc(x.weekday(iso))}</span></button>`;
    }).join("");
    const rows = list.rows.filter((trip) => x.dayOf(trip) === sel);
    return `<div class="dk-card"><div class="tr-bars" role="group" aria-label="${esc(T("Distance per day"))}">${bars}</div></div>` + KIT.label(x.weekday(sel, true), rows.length ? KIT.value(x.dist(of(sel).km)) : "")
      + (rows.length ? KIT.list(rows.map((trip) => this.openRow(trip, x, "--cp-accent")).reverse()) : this.middle(T("No trips on this day")))
      + this.middle(x.U.t("Without a position only time, distance and use are kept. A line on the map needs a position."));
  }

  /* The one switch. Only an administrator sees it, and only for a car whose own integration can report a place. */
  settings(week) {
    const p = this.win.pos;
    if (!p || !p.can_edit || !this.d.admin()) return "";
    if (!p.supported && !p.saved) return week ? "" : this.middle(T("This car does not report its position, so no line can be saved."));
    const rows = [], name = T("Save trip lines");
    if (p.supported) rows.push(KIT.row({ icon: ico("trip"), tone: "ok", title: name, sub: T("Saves where the car drives for {0} days, only in this Home Assistant.", this.x().F.num(p.retention_days)) + (p.reports ? "" : " " + T("The car gives no position right now.")), end: KIT.toggle(name, p.on, { attrs: { "data-tr": "save" } }) }));
    if (p.saved) rows.push(KIT.row({ icon: ico("trash"), tone: "bad", title: T("Delete saved lines"), tag: "button", end: KIT.chev(), attrs: { "data-tr": "erase" } }));
    return KIT.list(rows);
  }

  oneParts(m, x) {
    const w = this.win, t = w.trip;
    if (w.tripError) return { map: null, rows: this.fault(w.tripError) };
    if (!t) return { map: null, rows: this.wait() };
    const points = w.lines.get(w.id), at = Math.max(0, (w.list?.rows || []).findIndex((r) => r.id === t.id)), tone = TRIP_TONES[this.mapped(m) ? at % TRIP_TONES.length : 0], car = !!t.running && m.mapped;
    const map = points?.length > 1 ? { view: { lines: [{ trip: t, tone, points }], car, ends: !car } } : t.has_line && !points ? "wait" : null;
    return { map, rows: this.from(t) + this.detail(t, x, w.hasFuel ?? this.today?.has_fuel) };
  }

  /* ── touches ── */
  act(event) {
    const w = this.win, hit = event.target.closest?.("[data-tr]"); if (!w || !hit || !this.d.isOpen()) return;
    const kind = hit.dataset.tr;
    if ((event.type === "change") !== (kind === "save")) return;
    if (kind === "tab") { if (w.tab !== hit.dataset.v) { w.tab = hit.dataset.v; w.full = false; this.paint(); this.loadLines(); } }
    else if (kind === "step" && w.pick) this.move(Number(hit.dataset.v));
    else if (kind === "step") this.go(tripShift(w.day, Number(hit.dataset.v) * (this.mapped(this.place()) ? 1 : 7)), "");
    else if (kind === "walk") { const rows = w.list?.rows || []; w.step = rows[this.walked() + Number(hit.dataset.v) - 1]?.id || ""; this.paint(); }
    else if (kind === "cal") { w.cal = w.cal ? null : { month: tripMonth(w.pick?.to || w.sel || w.day), from: "" }; this.paint(); }
    else if (kind === "month") { w.cal.month = tripMonth(w.cal.month, Number(hit.dataset.v)); this.paint(); }
    else if (kind === "pick") this.pick(hit.dataset.v);
    else if (kind === "quick") { const now = this.x().today(); if (hit.dataset.v === "today") { w.cal = null; this.go(now, now); } else this.choose(tripShift(now, -29), now); }
    else if (kind === "more") { w.more++; this.paint(); }
    else if (kind === "settings") this.d.openSettings();
    else if (kind === "day") { w.sel = hit.dataset.v; this.paint(); }
    else if (kind === "trip") this.d.openTrip(hit.dataset.id);
    else if (kind === "center") this.map.center(this.box.querySelector("[data-s=map] [data-loc-map]"));
    else if (kind === "full") { w.full = !w.full; this.paint(); }
    else if (kind === "retry") this.retry(w);
    else if (kind === "nav") this.directions();
    else if (kind === "save") this.change("trips_positions_set", { on: hit.checked });
    else if (kind === "erase") this.erase(w);
  }
  /* The first day, then the last one; the same day twice is that day alone. */
  pick(iso) {
    const cal = this.win.cal, [from, to] = [cal.from || iso, iso].sort(); cal.at = iso; cal.bad = false;
    if (!cal.from) { cal.from = iso; this.paint(); }
    else if (tripDays(from, to) >= TRIP_MAX_DAYS) { cal.bad = true; this.paint(); }
    else this.choose(from, to);
  }
  choose(from, to) {
    const w = this.win; w.cal = null;
    if (from === to) { this.go(from, from); return; }
    w.pick = { from, to }; w.more = 1; w.full = false; w.day = to; w.sel = ""; this.loadList(false);
  }
  /* The arrows move chosen dates by their own length, never past today. */
  move(way) {
    const { from, to } = this.win.pick, today = this.x().today(), size = tripDays(from, to) + 1, end = tripShift(to, way * size), last = end > today ? today : end;
    this.choose(tripShift(last, 1 - size), last);
  }
  /* The arrow keys walk through the calendar, also into the next month. */
  keys(event) {
    const w = this.win, by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key], cell = event.target.closest?.("[data-tr=pick]");
    if (!w?.cal || !by || !cell) return;
    event.preventDefault(); const next = tripShift(cell.dataset.v, by); if (next > this.x().today()) return;
    w.cal.at = next; w.cal.month = tripMonth(next); this.paint(); this.box.querySelector(`[data-tr=pick][data-v="${next}"]`)?.focus({ preventScroll: true });
  }
  retry(w) {
    if (!w.pos) this.loadPositions();
    if (w.id) { this.loadTrip(false); this.paint(); return; }
    this.error = ""; this.loadList(false);
    if (!this.busy) this.load();
  }
  go(day, sel) {
    const w = this.win, today = this.x().today(), next = day > today ? today : day, before = w.span;
    w.pick = null; w.step = ""; w.day = next; w.sel = sel > today ? today : sel;
    if (this.range().key === before && w.list) this.paint(); else this.loadList(false);
  }
  directions() {
    const m = this.place(); if (!m.mapped) return;
    const link = document.createElement("a"); link.href = tripDirections(m.coord, navigator.userAgent); link.target = "_blank"; link.rel = "noopener noreferrer"; link.click();
  }
  async erase(w) {
    const yes = await UI.confirmDialog(this.box, T("Delete saved lines?"), T("All saved lines of this car are deleted. The trips themselves stay."), T("Delete"), this.d.config());
    if (yes && !w.gone) this.change("trips_positions_delete", {});
  }
  /* The switch and the rows show what the backend confirmed, also after a failure. */
  async change(op, data) {
    const w = this.win; if (w.saving) return; w.saving = true;
    try { const pos = await this.d.request(op, data); if (!w.gone) { w.pos = pos; if (!pos.saved) w.lines.clear(); } }
    catch (error) { this.d.toast(this.say(error), "error"); }
    w.saving = false; if (w.gone) return;
    const slot = this.box.querySelector("[data-s=rows]"); if (slot) slot._html = null; /* a refused change left the switch in the wrong state */
    if (op === "trips_positions_delete") { this.load(); } else this.paint();
  }
}

/* The card's adapter: one part per card, created on first use. */
DeepalS05Card.prototype._tripsPart = function () {
  return this._trips || (this._trips = new CompanionTrips({
    el: () => this._el, config: () => this._c, hass: () => this._hass, connected: () => this.isConnected, preview: () => !!this._isCompanionPreview,
    dark: () => this._hass?.themes?.darkMode !== false, vehicle: () => this._devName() || (this._el?.nm?.textContent || "").trim(), admin: () => !!(this._rawHass || this._hass)?.user?.is_admin,
    ready: () => !!this._companion?.vehicle_id, vehicleId: () => this._companion?.vehicle_id || "", revision: () => this._compSeenRevision,
    state: (key) => this._obj(key)?.state, unit: () => this._unit("sensor.total_odometer"),
    request: (op, data) => companionRequest(this._rawHass, this._companion, op, data), toast: (text, kind) => this._toast(text, kind),
    isOpen: () => !!this._tripSheet, open: () => { this._tripTab = ""; this._tripSheet = true; this._force(); }, tab: () => this._tripTab || "", force: () => this._force(),
    canSettings: () => this._locationPart().d.canSettings(), openSettings: () => this._locationPart().d.openSettings(),
    trip: () => this._tripOne || null, openTrip: (id) => { this._tripOne = id; this._force(); },
  }));
};
/* The same window in a host with its own header (the Control Center). `head` is told the title of an open trip and how to go back. */
function tripsMount(host, options) {
  let one = null, said = null;
  const read = (key) => { const hass = options.hass(), id = resolveId(hass, options.config(), key); return hass?.states?.[id]; };
  const show = (id) => { one = id; if (!id) { said = null; options.head(null); } part.sheet(host); };
  /* the title is written only when it changes, so its buttons keep the focus */
  const head = (sub) => { if (sub !== said) { said = sub; options.head({ title: T("Trip"), subtitle: sub, icon: "mdi:map-marker-path", back: () => show(null) }); } };
  const part = new CompanionTrips({
    strip: false, el: () => ({ box: host }), config: options.config, hass: options.hass, connected: () => true, preview: () => false,
    dark: () => options.hass()?.themes?.darkMode !== false, vehicle: options.vehicle, admin: () => !!options.hass()?.user?.is_admin,
    ready: () => true, vehicleId: options.vehicleId, revision: () => 0, state: (key) => read(key)?.state, unit: () => read("sensor.total_odometer")?.attributes?.unit_of_measurement,
    request: options.request, toast: options.toast, isOpen: () => true, open: () => {}, tab: () => (options.config()?.location_on ? "now" : "trips"), force: () => {},
    trip: () => one, openTrip: show, head,
  });
  part.sheet(host); part.sync();
  return { refresh: () => { part.sheet(host); part.sync(); }, destroy: () => part.destroy() };
}
registerCardComponent({ id: "trips", update: (card) => { if (card._trips || (card._c?.location_on && locMode(card._c) === "trips")) card._tripsPart().update(); }, destroy: (card) => { card._trips?.destroy(); card._trips = null; } });
