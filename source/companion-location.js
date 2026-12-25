/* ───────────────────────── Vehicle location on the card ─────────────────────────
 * Embedded section, Expandable row, Popup Quick Action and the shared window, all on the one model of
 * source/core/location-model.js. The map is Home Assistant's own map surface: no key, no subscription and no
 * second map engine. It is created only when it is seen and dropped when the section closes, the card is
 * removed or the window closes, so a disabled or collapsed feature costs nothing.
 * The card stays the only command authority: nothing here sends a service call. */

/* ─────────────── The native map surface ───────────────
 * The Lovelace Map Card is a frame around Home Assistant's own map element `ha-map`. `ha-map` draws the tiles,
 * the marker, the GPS accuracy circle, the zoom controls and the attribution, and it takes the theme from the
 * Home Assistant theme itself. We use that element directly, so the map is a surface and never a card inside
 * our card. The map card is the fallback for a frontend whose engine cannot be driven on its own; its frame is
 * then removed with Home Assistant's own card variables, never by touching its shadow DOM.
 * Nothing here loads a map library, a tile provider or a key of its own. */
const LOCATION_MAP_ENGINE = "ha-map";
/* Card elements that wrap the engine; used only by the fallback. */
const LOCATION_MAP_TAGS = ["hui-map-card", "ha-map-card"];

/* ─────────────── Opt-in map diagnosis ───────────────
 * What the map can be built from is not the same on every page: a dashboard sets the card loader, a custom panel
 * page does not until some Home Assistant map has loaded there. When no map appears, one line per step says which
 * part the page was missing. Off by default: nothing is printed unless the owner asks for it with
 * `window.__DEEPAL_MAP_DEBUG = true` in the browser console or `?map_debug=1` in the page address. The switch is
 * read on every step, so it can be turned on without a reload; no coordinate, no entity state and no token is ever
 * in these lines. Nothing is stored: this file keeps no browser state. */
function locMapDebug() {
  try {
    return window.__DEEPAL_MAP_DEBUG === true || /(?:^|[?&])map_debug=1(?:&|$)/.test(String(location.search || ""));
  } catch (_) { return false; }
}
function locMapLog(text, host) {
  if (!locMapDebug()) return;
  try { console.info("Deepal map:", text + (host ? " · box " + (host.dataset.map || "none") : "")); } catch (_) { /* a log must never block the map */ }
}

/* A card element that is already registered on this page, if any. Only the fallback needs one. */
function locMapEngine() { for (const tag of LOCATION_MAP_TAGS) if (customElements.get(tag)) return tag; return ""; }

/* Home Assistant's own card loader (window.loadCardHelpers) is available on every page of the frontend: it is set
 * once by the app entry point. Its createCardElement(config) imports the card module on demand, so the native map
 * card is defined even when nothing on the page has used a map before. The promise is kept for the session: one
 * loader, one registration, no repeated imports. A loader that is not there yet is looked up again on the next
 * attempt: a card can be built before the frontend has set it, and a cached "absent" would lose the map for good.
 * A failed load is not kept either, so a page that was briefly offline can still get its map. */
let LOCATION_HELPERS = null;
function locCardHelpers() {
  if (LOCATION_HELPERS) return LOCATION_HELPERS;
  const load = typeof window !== "undefined" && typeof window.loadCardHelpers === "function" ? window.loadCardHelpers : null;
  if (!load) return Promise.resolve(null);
  LOCATION_HELPERS = Promise.resolve().then(() => load()).then((helpers) => (helpers && typeof helpers.createCardElement === "function" ? helpers : null)).catch(() => {
    LOCATION_HELPERS = null;
    return null;
  });
  return LOCATION_HELPERS;
}

/* The map card's own configuration (fallback only). `theme_mode: "auto"` lets it follow hass.themes.darkMode
 * itself, so a theme change never needs a new map and never loses the zoom, pan or the marker. hours_to_show 0
 * keeps the history trail off: no recorder query and no path of past positions. */
function locMapConfig(entity) {
  return { type: "map", entities: [entity], default_zoom: LOCATION_ZOOM, hours_to_show: 0, theme_mode: "auto" };
}

/* The map engine on its own, or null when this frontend cannot drive it directly.
 * The element takes its entity list as `entities` (HaMapEntity objects, 2025.12 and later) or as `nodes`
 * (older releases); it reads the states, the theme and the connection from Home Assistant's contexts, and an
 * older release needs the `hass` property. Every difference between those two contracts stays here. */
function locMapNative(hass, entity) {
  if (!entity || !customElements.get(LOCATION_MAP_ENGINE)) return null;
  try {
    const el = document.createElement(LOCATION_MAP_ENGINE);
    el.className = "loc-native";
    const nodes = [{ entity_id: entity }];
    /* hass first: the entity setter reads the tracker state at once in every release we know, so it must already
       have the states. A release that takes the connection from a context ignores the property. */
    const takesHass = "hass" in el;
    if (takesHass) el.hass = hass;
    let wired = false;
    if ("entities" in el) { el.entities = nodes; wired = true; }
    if ("nodes" in el) { el.nodes = nodes; wired = true; }
    if (!wired) return null;
    if ("zoom" in el) el.zoom = LOCATION_ZOOM;
    if ("themeMode" in el) el.themeMode = "auto";
    else if ("darkMode" in el) el.darkMode = hass?.themes?.darkMode !== false;
    /* One fit when the map loads, so the car is in view; a later update never resets the zoom or pan of the user. */
    if ("autoFit" in el) el.autoFit = false;
    if ("fitZones" in el) el.fitZones = false;
    return el;
  } catch (error) {
    /* No coordinates are in this message, and there is nothing to repair: the caller shows the fallback note. */
    console.warn("Deepal Companion: the Home Assistant map could not start.", error && error.message);
    return null;
  }
}

/* One element from an already registered card tag (the last resort, and the path when the loader is absent). */
function locMapBuild(tag, hass, entity) {
  if (!tag || !entity) return null;
  try {
    const el = document.createElement(tag);
    el.className = "loc-native";
    const config = locMapConfig(entity);
    if (typeof el.setConfig === "function") el.setConfig(config);
    if ("entities" in el) el.entities = [{ entity }];
    if ("hoursToShow" in el) el.hoursToShow = 0;
    if ("defaultZoom" in el) el.defaultZoom = LOCATION_ZOOM;
    el.hass = hass;
    return el;
  } catch (error) {
    /* No coordinates are in this message, and there is nothing to repair: the caller shows the fallback note. */
    console.warn("Deepal Companion: the Home Assistant map could not start.", error && error.message);
    return null;
  }
}

/* Create the map for one tracker. Order: the engine on its own (the surface we want), then the card from the
 * loader, then an already registered card element, then an already registered engine. Null means "no native map
 * on this page", so the caller shows its own note.
 * Creating a card element is what imports the map card module, and that import is also what registers `ha-map`:
 * a page where no map card or Map dashboard was ever opened still gets a map. Never throws. */
async function locMapAttempt(hass, entity, step) {
  if (!entity) return null;
  const report = typeof step === "function" ? step : () => {};
  const direct = locMapNative(hass, entity);
  report("engine ha-map " + (customElements.get(LOCATION_MAP_ENGINE) ? "registered" : "missing") + ", direct map " + (direct ? "made" : "none"));
  if (direct) return direct;
  const helpers = await locCardHelpers();
  const loader = typeof window !== "undefined" && typeof window.loadCardHelpers === "function";
  report("card loader " + (loader ? "present" : "missing") + ", helpers " + (helpers ? "ready" : "none"));
  if (helpers) {
    let card = null;
    try {
      card = helpers.createCardElement(locMapConfig(entity));
      if (card && typeof card.then === "function") card = await card;
    } catch (error) {
      console.warn("Deepal Companion: the Home Assistant map card could not be created.", error && error.message);
      card = null;
    }
    report("map card " + (card && card.localName ? card.localName : "none") + " created");
    /* An unknown card type comes back as an error card: it is not a map, so it is not used. */
    if (card && LOCATION_MAP_TAGS.includes(card.localName) && typeof card.setConfig === "function") {
      /* The import above registers the engine: keep the surface and throw the card frame away. */
      const engine = locMapNative(hass, entity);
      if (engine) { try { card.remove(); } catch (_) { /* the unused frame is dropped with its page */ } return engine; }
      card.className = "loc-native";
      card.hass = hass;
      return card;
    }
  }
  const tag = locMapEngine();
  report("registered map card " + (tag || "none"));
  return tag ? locMapBuild(tag, hass, entity) : locMapNative(hass, entity);
}

/* Nothing on this page can draw a map yet: the engine is not registered and the frontend's card loader is not there
 * either. That is the one case a moment of waiting can repair; everything else is a real failure. */
function locMapWaiting() {
  return !customElements.get(LOCATION_MAP_ENGINE) && !customElements.get(LOCATION_MAP_TAGS[0]) && !customElements.get(LOCATION_MAP_TAGS[1])
    && !(typeof window !== "undefined" && typeof window.loadCardHelpers === "function");
}

/* The map is asked for a few times with a short, growing wait (1.6 s in all) while the frontend has nothing to draw
 * with yet. A card can be built before the map card module is imported, and one early look is not "no map". No
 * polling: the waits end, and the caller then shows its own note. Never throws. */
const LOCATION_MAP_WAITS = [0, 200, 500, 900];
/* A loader that never answers is a failure too: one attempt may not hold the surface in "starting" for ever.
 * The cap is generous on purpose. The map card module is a separate download, and a phone that answers after the
 * old 2 s limit lost a map that was already on its way: the attempt was thrown away and the page said
 * "Map unavailable". A page with nothing to draw with still answers at once, so it still fails at once. */
const LOCATION_MAP_ATTEMPT_MS = 8000;
/* A failed map is asked again after a pause. The first paint of a card can be earlier than the page it sits on: a
 * dashboard sets its own card loader when its panel starts, so on a slow phone the first look finds nothing and the
 * map is there a moment later. Two more looks, two seconds apart, and then the card stops and keeps its note. */
const LOCATION_MAP_RETRIES = 2;
const LOCATION_MAP_RETRY_MS = 2000;
function locMapTimed(hass, entity, step) {
  let timer = 0;
  const cap = new Promise((done) => { timer = setTimeout(() => done(null), LOCATION_MAP_ATTEMPT_MS); });
  /* The cap is cleared as soon as the attempt answers, so a fast map (or a fast failure) leaves no timer behind. */
  return Promise.race([locMapAttempt(hass, entity, step), cap]).finally(() => clearTimeout(timer));
}
async function locMapCreate(hass, entity, step) {
  if (!entity) return null;
  const report = typeof step === "function" ? step : () => {};
  for (let i = 0; i < LOCATION_MAP_WAITS.length; i++) {
    const wait = LOCATION_MAP_WAITS[i];
    if (wait) await new Promise((done) => setTimeout(done, wait));
    report("try " + (i + 1) + "/" + LOCATION_MAP_WAITS.length + " after " + wait + " ms");
    const el = await locMapTimed(hass, entity, report);
    report("try " + (i + 1) + " result " + (el ? el.localName : "none") + ", page " + (locMapWaiting() ? "still empty" : "has a map source"));
    if (el || !locMapWaiting()) return el;
  }
  return null;
}

/* ─────────────── The car on the map ───────────────
 * The marker is our own top view, handed to the engine as a fixed (not editable) `editableLocations` entry, its one
 * public way to place an element. An engine without it keeps the standard tracker marker. Styles are inline because
 * the element is moved into the map's shadow root. The red mark says the place shown is not the car's. */
const LOCATION_CAR_SIZE = [36, 74];
function locCarElement() {
  const el = document.createElement("div");
  el.style.cssText = "position:relative;pointer-events:none";
  el.innerHTML = `<img alt="" draggable="false" style="display:block;width:100%;height:100%"><span aria-hidden="true" style="position:absolute;top:-7px;right:-9px;display:none;place-items:center;width:18px;height:18px;border-radius:50%;border:2px solid var(--card-background-color);background:var(--error-color);color:var(--text-primary-color);font:800 13px/1 sans-serif">!</span>`;
  return el;
}

/* The shared part of every surface. State: the section node, the expanded choice, the open maps and the
 * generation of each host (a map that arrives after its host closed is thrown away). */
class CompanionLocationPart {
  constructor(deps) {
    this.d = deps; this.node = null; this.expanded = false; this.shape = ""; this.last = null; this.maps = new Map();
    this.tokens = new WeakMap(); this.onClick = (event) => this.tap(event); this.car = null;
  }
  /* ── direction: kept in memory only, never stored ── */
  track(m) {
    if (!m.mapped || !m.coord) return;
    let car = this.car;
    if (!car || car.entity !== m.entity) car = this.car = { entity: m.entity, track: null, asked: false };
    car.track = locStep(car.track, m.coord, m.heading);
    if (car.track.heading === null && !car.asked) this.askHistory(car);
  }
  /* A parked car sends no direction: it is read once from the positions Home Assistant already recorded. */
  askHistory(car) {
    const hass = this.d.hass();
    if (this.d.preview() || !hass || typeof hass.callWS !== "function") return;
    car.asked = true;
    Promise.resolve(hass.callWS({ type: "history/history_during_period", start_time: new Date(Date.now() - 7 * 86400000).toISOString(),
      entity_ids: [car.entity], minimal_response: false, no_attributes: false, significant_changes_only: false })).then((result) => {
      if (this.car !== car || (car.track && car.track.heading !== null)) return;
      const heading = locHistoryHeading(result && result[car.entity]);
      if (heading === null) return;
      car.track = { anchor: car.track && car.track.anchor, heading };
      for (const record of this.maps.values()) this.paintCar(record);
    }).catch(() => { /* no recorder: the car points north */ });
  }
  /* Place, turn and mark the car on one map. Nothing is written when nothing changed. */
  paintCar(record) {
    const map = record.el, m = record.m, view = record.view;
    if (view) this.paintView(record);
    if (!map || !m || !("editableLocations" in map)) return;
    const at = m.mapped ? m.coord : m.home;
    if (view && !(view.car && m.mapped)) { this.placeMarks(record); return; }
    if (!at) return;
    const url = carMarkerUrl(this.d.config()?.car_color), heading = (m.mapped && this.car && this.car.entity === m.entity && this.car.track && this.car.track.heading) || 0;
    const sig = [at.lat, at.lon, heading, m.mapped, m.accuracy, url, view ? view.sig : ""].join("|");
    if (record.sig === sig) return;
    const first = !record.car;
    if (first) { record.car = locCarElement(); record.angle = heading; }
    record.sig = sig;
    const img = record.car.querySelector("img"), mark = record.car.querySelector("span");
    if (img.getAttribute("src") !== url) img.setAttribute("src", url);
    /* The short way round: from 350 to 10 degrees is a turn of 20, not of 340. */
    record.angle += ((((heading - record.angle) % 360) + 540) % 360) - 180;
    img.style.transition = first || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "none" : "transform .8s ease";
    img.style.transform = `rotate(${record.angle}deg)`;
    mark.style.display = m.mapped ? "none" : "grid";
    const entry = { id: "deepal-car", location: [at.lat, at.lon], element: record.car, elementSize: LOCATION_CAR_SIZE };
    if (m.mapped && m.accuracy > 0) entry.radius = m.accuracy;
    if (first) map.entities = [];
    map.editableLocations = view ? [...view.marks, entry] : [entry];
  }
  /* ── lines of saved trips (companion-trips.js) ──
   * view = { sig, fit, car, paths, marks, bounds }: `paths` is the engine's own property, `marks` are fixed elements like the
   * car. `fit` names what the map shows: the map is fitted when it changes and the user's zoom and pan stay otherwise. */
  paintView(record) {
    const map = record.el, view = record.view;
    if (!map || record.viewSig === view.sig) return;
    record.viewSig = view.sig;
    if ("paths" in map) map.paths = view.paths;
    if (record.fitted !== view.fit) { record.fitted = view.fit; this.fit(record); }
  }
  placeMarks(record) {
    if (record.sig === "marks|" + record.view.sig) return;
    record.sig = "marks|" + record.view.sig;
    record.el.entities = [];
    record.el.editableLocations = [...record.view.marks];
  }
  /* Current engines keep a fit that comes before they are ready; an older one (it has no editableLocations) forgets it, so it is
   * asked again for a few seconds. */
  fit(record, tries = 0) {
    clearTimeout(record.fitTimer);
    const map = record.el, view = record.view, m = record.m;
    const points = view && view.bounds.length ? view.bounds : m && m.mapped ? [[m.coord.lat, m.coord.lon]] : [];
    if (!map || !points.length || typeof map.fitBounds !== "function") return;
    try { map.fitBounds(points, { zoom: LOCATION_ZOOM, pad: 0.15 }); } catch (_) { /* a fit must never block the card */ }
    if (!("editableLocations" in map) && !map.leafletMap && tries < 20) record.fitTimer = setTimeout(() => this.fit(record, tries + 1), 250);
  }
  /* The centre button of a map that is already drawn: back to the car or to the lines, without building a new map. */
  center(host) { const have = this.maps.get(host); if (have && have.el) this.fit(have); }
  /* Cost nothing while the feature is off: no node, no map, no listener. */
  update() {
    const c = this.d.config(), hass = this.d.hass(), el = this.d.el();
    if (!c || !hass || !el || !el.card || !this.d.connected()) { this.destroy(); return; }
    this.bind(el);
    const m = locRead(hass, c);
    this.track(m);
    if (m.status === "ok" && m.coord) this.last = { entity: m.entity, coord: m.coord, at: Date.now() };
    const mode = locMode(c), hidden = (c.hidden || []).includes("location");
    if (mode === "hero") { this.hero(el, m, c, hidden); this.prune(el); return; }
    this.heroOff(el);
    const show = !!m.configured && mode !== "popup" && mode !== "trips" && !hidden && (m.status === "ok" || !m.hide);
    if (!show) { if (this.node) { this.node.remove(); this.node = null; this.shape = ""; } this.prune(el); return; }
    const node = this.ensure(el);
    if (!node) return;
    const v = locView(m);
    const shape = `${mode}|${m.status === "ok" ? "live" : "note"}|${m.mapped ? "map" : m.home ? "home" : "plain"}|${this.expanded ? "open" : "closed"}|${this.d.preview() ? "demo" : "real"}`;
    node.hidden = false; node.dataset.mode = mode;
    node.style.order = String(Math.max(0, (c.order || []).indexOf("location")));
    if (shape !== this.shape) { this.shape = shape; node.innerHTML = this.markup(m, v, mode); }
    this.paint(node, m, v);
    const host = node.querySelector("[data-loc-map]");
    if (host && (mode === "embed" || this.expanded)) this.mountHost(host, m); else if (host) this.drop(host);
    this.prune(el);
  }
  /* ── Hero Map: the vehicle image area switches to the map, and back ──
   * The button lives in the hero toolbar that card.js builds; it is read-only and never sends a command. The chosen
   * view is temporary UI state on the card, so an unrelated entity update keeps the map where the user left it. */
  hero(el, m, c, hidden) {
    const btn = this.d.locBtn(), hm = this.d.heroMap();
    const ok = !!m.configured && !hidden && (m.status === "ok" || !m.hide);
    if (!ok && this.d.heroView()) this.d.heroOff();
    const on = ok && !!this.d.heroView();
    if (btn) {
      if (btn.hidden === ok) btn.hidden = !ok;
      if (ok) {
        const ic = on ? "close" : "pin";
        if (btn._ic !== ic) { btn._ic = ic; btn.innerHTML = ico(ic); }
        const label = T(on ? "Show vehicle" : "Show vehicle location");
        if (btn.getAttribute("aria-label") !== label) { btn.setAttribute("aria-label", label); btn.title = label; }
        /* the X alone says the map is open: no ring around it */
        btn.classList.remove("on");
        btn.setAttribute("aria-pressed", String(on));
      } else { btn.classList.remove("on"); btn.removeAttribute("aria-pressed"); btn._ic = ""; }
    }
    if (this.node) { this.node.remove(); this.node = null; this.shape = ""; }
    if (!hm) return;
    if (hm.hidden === on) hm.hidden = !on;
    if (el && el.hero) { if (on) el.hero.dataset.hmap = "1"; else delete el.hero.dataset.hmap; }
    const host = hm.querySelector("[data-loc-map]");
    if (!on) { if (host) this.drop(host); return; }
    const v = locView(m), live = m.status === "ok" && m.mapped;
    /* The reading has no vehicle position: a compact, neutral heading, never a warning-size one. */
    hm.classList.toggle("muted", m.status !== "ok");
    /* The vehicle identity is part of the map header: the hero title leaves this corner to the native zoom control,
     * so the name and the configured identifier carry the identity here, in both views. */
    const id = this.d.identity ? this.d.identity() : null;
    const kicker = id && id.name ? id.name + (id.plate ? " · " + id.plate : "") : T("Map and trips");
    this.text(hm, "[data-loc-kicker]", kicker);
    this.text(hm, "[data-loc-name]", v.text);
    this.mountHost(host, m);
    /* The map's own state decides which words are allowed: a map that cannot be drawn says so once, in its own
     * box, and the header then claims nothing about tiles. */
    const failed = !!host && host.dataset.map === "failed";
    this.text(hm, "[data-loc-sub]", failed ? "" : m.status === "ok" ? (live ? T("GPS available") : T("Map shows your home zone")) : v.sub);
    /* Only a real vehicle position gives a time or an accuracy; the home stand-in never shows either. */
    let meta = "";
    const when = live ? (m.observed || m.updated) : null, age = when ? Date.now() - Date.parse(when) : NaN;
    if (Number.isFinite(age) && age >= 0) meta = (m.observed && live ? T("Last GPS fix") : T("Last tracker update")) + " · " + locAgo(age);
    if (live && m.accuracy !== null) meta = (meta ? meta + " · " : "") + "±" + Math.round(m.accuracy) + " " + m.accuracyUnit;
    if (!live && m.home) meta = T("Map shows your home zone");
    this.text(hm, "[data-loc-meta]", failed ? "" : meta);
  }
  /* Leave Hero Map: hide the button, drop the map and give the hero back to the vehicle. */
  heroOff(el) {
    if (this.d.heroView()) this.d.heroOff();
    const btn = this.d.locBtn();
    if (btn && !btn.hidden) { btn.hidden = true; btn.classList.remove("on"); btn.removeAttribute("aria-pressed"); btn._ic = ""; }
    if (el && el.hero && el.hero.dataset.hmap !== undefined) delete el.hero.dataset.hmap;
    const hm = this.d.heroMap();
    if (!hm || hm.hidden) return;
    hm.hidden = true;
    const host = hm.querySelector("[data-loc-map]");
    if (host) this.drop(host);
  }
  /* One map host, one rule: the synthetic preview shows a labelled placeholder, a real card gets the native map. */
  mountHost(host, m, view) {
    if (!host) return;
    if (this.d.preview()) {
      this.drop(host);
      if (!host.querySelector(".loc-map-tag")) { host.classList.add("loc-map-demo"); host.innerHTML = `<span class="loc-map-tag">${esc(T("Map preview"))}</span>`; }
      return;
    }
    host.classList.remove("loc-map-demo");
    if (host.querySelector(".loc-map-tag")) host.innerHTML = "";
    if (view || this.want(m)) this.mount(host, m, view); else this.drop(host);
  }
  /* ── markup ── */
  /* The map host, or the note that stands in for it. The Appearance Studio shows a labelled placeholder: a
   * preview must not request map tiles for a position that is not the car's. */
  mapMarkup(preview, home) {
    if (preview) return `<div class="loc-map loc-map-demo" role="img" aria-label="${esc(T("Map preview"))}"><span class="loc-map-tag">${esc(T("Map preview"))}</span></div>`;
    return `<div class="loc-map" data-loc-map${home ? " data-loc-home" : ""}></div>`;
  }
  /* The map of a reading without a vehicle position, drawn at the home zone Home Assistant already knows. The
   * caption says what the map shows, so the home zone is never read as the car's position. */
  homeMarkup(demo) {
    return this.mapMarkup(demo, true) + (demo ? "" : `<p class="loc-cap" data-loc-cap>${esc(T("Map shows your home zone"))}</p>`);
  }
  /* Embedded: the map is the surface, with a short line of text over its own lower gradient. Expandable: one
   * compact strip that opens the same map underneath. Neither draws a card inside the card. */
  markup(m, v, mode) {
    const demo = this.d.preview(), canMap = m.mapped || !!m.home;
    const head = `<span class="loc-ic" data-loc-ic></span><span class="loc-tx"><b data-loc-name>${esc(v.text)}</b><small data-loc-sub></small></span>`;
    if (mode === "embed") {
      const map = canMap ? this.mapMarkup(demo, !m.mapped) : "";
      return `<div class="locamb">${map}<div class="locamb-g" aria-hidden="true"></div>
        <button class="locamb-b" data-loc-open type="button" aria-label="${esc(T("Open map"))}"><span class="locamb-k">${esc(T("Map and trips"))}</span>${head}<small class="locamb-c" data-loc-cap hidden></small></button></div>`;
    }
    const body = canMap ? this.mapMarkup(demo, !m.mapped) : `<p class="loc-note">${esc(T("Map unavailable"))}</p>`;
    return `<div class="loc-strip-w"><button class="loc-strip" data-loc-toggle type="button" aria-expanded="${this.expanded}" aria-label="${esc(T("Show the map"))}">${head}<i class="loc-chev" aria-hidden="true"></i></button>${this.expanded ? `<div class="loc-body">${body}<small class="loc-cap" data-loc-cap hidden></small><button class="loc-go wide" data-loc-open type="button" aria-label="${esc(T("Open map"))}">${ico("pin")}<span>${esc(T("Open map"))}</span></button></div>` : ""}</div>`;
  }
  /* ── painting: text only, so the native map keeps its zoom and pan ── */
  paint(node, m, v) {
    const icon = node.querySelector("[data-loc-ic]");
    if (icon && icon._ic !== v.icon) { icon._ic = v.icon; icon.innerHTML = ico(v.icon); }
    this.text(node, "[data-loc-name]", v.text);
    /* A section whose map could not be drawn claims nothing about the tiles: its own box says so once. */
    const host = node.querySelector("[data-loc-map]"), failed = !!host && host.dataset.map === "failed";
    this.text(node, "[data-loc-sub]", failed ? "" : m.status === "ok" ? (m.mapped ? T("GPS available") : T("Map shows your home zone")) : v.sub);
    /* The home stand-in is named once, in small letters, and never as the car's position. */
    const cap = node.querySelector("[data-loc-cap]");
    if (cap) {
      const on = !failed && m.status !== "ok" && !!m.home;
      if (cap.hidden === on) cap.hidden = !on;
      if (on) this.text(node, "[data-loc-cap]", T("Map shows your home zone"));
    }
    const row = node.querySelector("[data-loc-toggle]");
    if (row) row.setAttribute("aria-expanded", String(this.expanded));
    node.classList.toggle("live", m.status === "ok");
    node.classList.toggle("muted", m.status !== "ok");
  }
  text(root, selector, value) {
    const node = root.querySelector(selector);
    if (node && node.textContent !== String(value || "")) node.textContent = String(value || "");
  }
  /* ── nodes and maps ── */
  bind(el) {
    if (el.card && !el.card._locBound) { el.card._locBound = true; el.card.addEventListener("click", this.onClick, true); }
  }
  tap(event) {
    const target = event.target;
    if (!target || !target.closest) return;
    /* The card section, the hero map and the shared window's own host all open the same window. */
    const hero = this.d.heroMap ? this.d.heroMap() : null;
    if (!((this.node && this.node.contains(target)) || (hero && hero.contains(target)))) return;
    if (target.closest("[data-loc-open]")) { event.stopPropagation(); this.d.open(); return; }
    if (target.closest("[data-loc-toggle]")) { event.stopPropagation(); this.expanded = !this.expanded; this.update(); }
  }
  ensure(el) {
    if (!this.node) { this.node = document.createElement("section"); this.node.className = "locsec"; this.node.setAttribute("data-loc", ""); }
    if (this.node.parentNode !== el.card) { const foot = el.card.querySelector(":scope>.foot"); if (foot) foot.before(this.node); else el.card.append(this.node); }
    return this.node;
  }
  /* The entity the map is drawn for: the car's tracker, or the home zone when the car has no position. */
  want(m) { return m.mapped ? m.entity : m.home ? "zone.home" : ""; }
  /* One map per host, created once and kept while its tracker stays the same. A creation that finishes after the
   * host was closed, emptied or asked for another map is thrown away (the host generation says so). */
  mount(host, m, view) {
    /* a map of trips stays the same map when the car's position comes or goes */
    const key = view ? m.entity || "zone.home" : this.want(m);
    if (!key) return this.drop(host);
    const have = this.maps.get(host);
    if (have && have.key === key) {
      have.m = m; have.view = view;
      /* Same tracker, same map: only the connection and the theme are passed on, so the zoom, pan and marker stay. */
      if (have.el) {
        const hass = this.d.hass();
        if (hass && have.el.hass !== hass) have.el.hass = hass;
        if ("darkMode" in have.el) have.el.darkMode = this.d.dark() !== false;
        this.paintCar(have);
        return;
      }
      if (have.pending) return;
      /* A map that failed earlier is asked for again, but only while its budget is left and never from a burst of
       * renders: the retry timer set below is the normal path, this is for a surface that repaints much later. */
      if (have.fails >= LOCATION_MAP_RETRIES || Date.now() - have.at < LOCATION_MAP_RETRY_MS) return;
      this.start(host, have);
      return;
    }
    /* Any other record (another tracker, or a map still being created for the previous one) is thrown away here:
     * drop() bumps the generation, so a creation that finishes later is discarded instead of landing in the box. */
    this.drop(host);
    const record = { el: null, key, m, view, car: null, sig: "", angle: 0, pending: true, timer: 0, retry: 0, fails: 0, at: 0 };
    this.maps.set(host, record);
    this.start(host, record);
  }
  /* One creation for one record. The host says what it is doing, so every surface can word itself from the same
   * place: init, ready, failed. Never throws. */
  start(host, record) {
    const key = record.key, token = (this.tokens.get(host) || 0) + 1;
    this.tokens.set(host, token);
    record.pending = true;
    host.dataset.map = "init";
    host.querySelector(".loc-nomap")?.remove();
    if (record.timer) clearTimeout(record.timer);
    if (record.retry) clearTimeout(record.retry);
    record.retry = 0;
    /* A wait that is longer than a moment is shown as loading. It is never shown as a failure. */
    record.timer = setTimeout(() => {
      if (this.maps.get(host) !== record || record.el) return;
      this.note(host, T("Loading…"));
    }, 900);
    locMapLog("map requested for " + key, host);
    locMapCreate(this.d.hass(), key, (text) => locMapLog(text, host)).then((el) => {
      clearTimeout(record.timer);
      if (this.maps.get(host) !== record) return;
      record.pending = false;
      if (!el) {
        record.el = null;
        record.fails += 1;
        record.at = Date.now();
        host.dataset.map = "failed";
        this.note(host, T("Map unavailable"));
        locMapLog("no map on this page", host);
        /* Something on this page can still change after the first paint: a dashboard sets its card loader when its
         * own panel starts, and a phone can be slower than the card. One more look after a pause, a small number of
         * times, and then the card stops with its note. The budget is finite: this is not polling. */
        if (record.fails <= LOCATION_MAP_RETRIES) {
          record.retry = setTimeout(() => {
            if (this.maps.get(host) !== record || record.el || record.pending || !host.isConnected) return;
            this.start(host, record);
          }, LOCATION_MAP_RETRY_MS);
        }
        this.refresh();
        return;
      }
      if (this.tokens.get(host) !== token || !host.isConnected) {
        try { el.hass = undefined; el.remove(); } catch (_) { /* a discarded map must never block the card */ }
        this.drop(host);
        return;
      }
      record.el = el;
      host.dataset.map = "ready";
      locMapLog("map ready: " + el.localName, host);
      host.removeAttribute("data-nomap");
      host.querySelector(".loc-nomap")?.remove();
      /* Before the map is shown, so its first fit already includes the car. */
      this.paintCar(record);
      host.append(el);
      const hass = this.d.hass();
      if (hass && el.hass !== hass) el.hass = hass;
      this.refresh();
    });
  }
  /* One compact note in a map box (loading or unavailable), never two. */
  note(host, text) {
    const seen = host.querySelector(".loc-nomap");
    if (seen) { if (seen.textContent !== text) seen.textContent = text; return; }
    const note = document.createElement("p");
    note.className = "loc-nomap";
    note.textContent = text;
    host.append(note);
  }
  /* The words of the surface depend on the map's state, so a map that resolves after its first paint asks for one
   * more paint. The card's own force is idempotent: the same map is kept, no new one is made. */
  refresh() { try { if (this.d.force) this.d.force(); } catch (_) { /* a repaint must never block the card */ } }
  remount(host) {
    if (!host) return;
    this.drop(host);
    const c = this.d.config(), m = locRead(this.d.hass(), c);
    if (this.want(m)) this.mount(host, m);
  }
  drop(host) {
    if (!host) return;
    const have = this.maps.get(host);
    this.maps.delete(host);
    /* A newer generation makes any map still being created for this host stale, and the box forgets both its note
     * and its state, so the next visit starts clean, with a full retry budget. */
    this.tokens.set(host, (this.tokens.get(host) || 0) + 1);
    if (have && have.timer) clearTimeout(have.timer);
    if (have && have.retry) clearTimeout(have.retry);
    if (have && have.fitTimer) clearTimeout(have.fitTimer);
    delete host.dataset.map;
    host.querySelector(".loc-nomap")?.remove();
    host.removeAttribute("data-nomap");
    if (!have) return;
    /* Empty the entity list first: the engine releases its marker, accuracy circle and tile listeners with it. */
    try { if (have.el) { if ("entities" in have.el) have.el.entities = []; if ("nodes" in have.el) have.el.nodes = []; if ("editableLocations" in have.el) have.el.editableLocations = []; if (have.view && "paths" in have.el) have.el.paths = []; if ("hass" in have.el) have.el.hass = undefined; have.el.remove(); } } catch (_) { /* a removed map must never block the card */ }
    host.querySelector(".loc-native")?.remove();
    host.removeAttribute("data-nomap");
  }
  /* A map whose host left the page (window closed, section collapsed, card rebuilt) is dropped here. */
  prune(el) {
    const box = el && el.box, open = !!this.d.sheetOpen();
    for (const host of [...this.maps.keys()]) {
      /* A map inside the open window stays while the window is open; every other host must still sit on a surface. */
      if (box && box.contains(host)) { if (!open) this.drop(host); continue; }
      if (!host.isConnected || !host.closest(".locsec, .loc-mapwrap, .hmap")) this.drop(host);
    }
  }
  destroy() {
    for (const host of [...this.maps.keys()]) this.drop(host);
    this.maps.clear();
    if (this.node) { this.node.remove(); this.node = null; }
    this.shape = ""; this.expanded = false; this.car = null;
  }
}

/* The card's adapter: one part per card, created on first use. */
DeepalS05Card.prototype._locationPart = function () {
  return this._location || (this._location = new CompanionLocationPart({
    el: () => this._el, config: () => this._c, hass: () => this._hass, connected: () => this.isConnected,
    preview: () => !!this._isCompanionPreview, head: () => true,
    /* Hero Map: the toolbar button, the hero map box and the temporary view live on the card. */
    locBtn: () => this._el && this._el.locbtn, heroMap: () => this._el && this._el.hmap,
    heroView: () => !!this._heroMap, heroOff: () => { this._heroMap = false; },
    dark: () => this._hass?.themes?.darkMode !== false, vehicle: () => this._devName() || this._c?.name || "", force: () => this._force(),
    /* The identity the hero already shows: the configured name and the plate, read from the hero itself. */
    identity: () => { const el = this._el; return el && el.nm ? { name: (el.nm.textContent || "").trim(), plate: el.plate ? (el.plate.textContent || "").trim() : "" } : null; },
    open: () => { if (!locRead(this._hass, this._c).configured) return; if (this._isCompanionPreview) return; this._tripTab = "now"; this._tripSheet = true; this._force(); },
    sheetOpen: () => false,
    /* The window's settings gear: the dashboard opens at Control Center -> Vehicle location settings (Appearance Studio, Layout).
       Administrators only, and only while the card shows its own Settings button, exactly like that button. */
    canSettings: () => !!(this._rawHass || this._hass)?.user?.is_admin && this._c?.show_customize !== false,
    openSettings: () => { this._closeSheet(); history.pushState(null, "", "/deepal-companion#control-center/location-setup"); window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } })); },
  }));
};
registerCardComponent({ id: "location", update: (card) => card._locationPart().update(), destroy: (card) => { card._location?.destroy(); card._location = null; } });
