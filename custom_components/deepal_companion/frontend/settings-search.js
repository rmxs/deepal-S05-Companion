/* Settings search: the one registry of everything the Control Center can open as a setting, and the one ranking.
   Three sources, no second hand-kept copy of a setting:
   1. the Control Center's own destinations (the Settings page categories and shortcuts), passed in by the caller;
   2. every setting of Card & appearance, read from the Studio editor's own markup (DeepalS05Settings.catalog), so a
      setting added to a tab is found without editing this file;
   3. NESTED below: settings that live inside another workspace (Charger setup, Alert Center, Automation protection,
      Comfort defaults, Maintenance, Data, Health, Charging profiles & tariffs). Each names the workspace that
      opens (`act`) and the English label to scroll to inside it (`find`).
   Texts are the English strings the app already translates, so a translated label is searchable in every language. */

const fold = value => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/ς/g, "σ");

/* Words that mean the same thing for a search. A query word also matches every word of its group, a little lower than
   an exact match. Latin and Greek spellings are folded (accents and final sigma) before they are compared. */
const SYNONYMS = [
  ["location", "gps", "map", "position", "zone", "where", "μαπ", "χαρτης", "θεση", "ubicacion", "mapa", "posicion", "posizione", "mappa", "standort", "karte", "position"],
  ["battery", "soc", "state of charge", "battery level", "μπαταρια", "bateria", "batteria", "batterie", "akku"],
  ["protection", "protect", "safety", "guard", "προστασια", "proteccion", "protezione", "schutz"],
  ["temperature", "temp", "celsius", "heat", "cool", "θερμοκρασια", "temperatura", "temperatur"],
  ["limit", "target", "goal", "ladegrenze", "ladeziel", "grenze", "ziel", "limite", "objetivo", "obiettivo", "οριο", "στοχος"],
  ["charging", "charge", "charger", "wallbox", "φορτιση", "carga", "ricarica", "laden", "ladung"],
  ["tariff", "price", "cost", "rate", "kwh", "tarif", "τιμολογιο", "τιμη", "precio", "tarifa", "prezzo", "tariffa", "preis"],
  ["notification", "alert", "push", "message", "ειδοποιηση", "notificacion", "notifica", "benachrichtigung", "alerta", "avviso"],
  ["quiet", "silent", "night", "do not disturb", "ησυχια", "silencio", "silenzio", "ruhe"],
  ["colour", "color", "accent", "theme", "dark", "light", "χρωμα", "θεμα", "tema", "farbe"],
  ["layout", "order", "arrange", "sections", "διαταξη", "disposicion", "disposizione", "anordnung"],
  ["sensor", "entity", "αισθητηρας", "sensore", "entitat"],
  ["maintenance", "service", "interval", "reminder", "συντηρηση", "mantenimiento", "manutenzione", "wartung"],
  ["preconditioning", "precondition", "climate", "pre heat", "pre cool", "κλιματισμος", "climatizacion", "climatizzazione", "vorklimatisierung"],
  ["backup", "export", "import", "restore", "database", "json"],
  ["diagnostics", "health", "errors", "problem", "check", "υγεια", "salud", "salute", "gesundheit"],
  ["tyre", "tire", "pressure", "ελαστικα", "neumatico", "pneumatico", "reifen"],
  ["costume", "outfit", "holiday", "season", "calendar", "christmas", "xmas", "halloween", "ghost", "easter", "bunny", "summer", "carnival", "tron", "ντυσιμο", "στολη", "γιορτη", "εποχη", "ημερολογιο", "χριστουγεννα", "πρωτοχρονια", "πασχα", "καλοκαιρι", "φαντασμα", "αποκριες", "kostum", "weihnachten", "neujahr", "ostern", "sommer", "gespenst", "karneval", "disfraz", "navidad", "pascua", "verano", "fantasma", "carnaval", "natale", "capodanno", "pasqua", "estate", "carnevale"],
  ["language", "locale", "translation", "γλωσσα", "idioma", "lingua", "sprache"],
  ["fuel", "petrol", "gas", "refuel", "καυσιμο", "combustible", "carburante", "kraftstoff"],
  ["intelligent", "smart", "automatic", "conditional", "έξυπνο", "εξυπνο", "inteligente", "intelligente", "intelligent", "klug"],
  ["schedule", "timer", "plan", "programme", "προγραμμα", "programa", "programma", "zeitplan"],
];

/* Settings that live inside another workspace. `title`/`text`/`find` are the strings the app translates already.
   label: the text the window shows (or a list: the first one that is there); fold: the data-act of the button that opens
   the folded part holding it, when that part is not drawn while closed.
   needs: "fuel" (plug-in hybrid) or "ev"; admin: hidden from non-administrators like the page that holds it. */
const NESTED = [
  ["tariffs", "mdi:map-marker-outline", "Locations", "Name, price and energy source of each charging place", "open:tariffs", "Add location", "gps map place home work", ["Charging profiles & tariffs"]],
  ["tariffs-free", "mdi:gift-outline", "Free charging", "Zero-cost charging at a location", "open:tariffs", "Free charging", "zero cost no price", ["Charging profiles & tariffs"]],
  ["tariffs-suggest", "mdi:star-outline", "Suggest for new charges", "The usual place for the Charging detected reminder", "open:tariffs", "Suggest for new charges", "default usual reminder", ["Charging profiles & tariffs"]],
  ["tariffs-source", "mdi:flash-outline", "Energy source", "Where the energy of a charge is read from", "open:tariffs", "Energy source", "meter kwh estimate", ["Charging profiles & tariffs"]],
  ["charger-device", "mdi:ev-station", "Charger type", "Auto (switch or lock) or a Feyree (Tuya Local) wallbox", "open:charger-setup", "Charger type", "wallbox feyree tuya device", ["Charger setup"]],
  ["charger-stop", "mdi:hand-back-left-outline", "Stop control", "The lock or switch that stops charging", "open:charger-setup", "Stop control", "lock switch stop", ["Charger setup"]],
  ["charger-power", "mdi:flash", "Power sensor (optional)", "A power sensor from any device", "open:charger-setup", "Power sensor (optional)", "kw watt sensor", ["Charger setup"]],
  ["charger-energy", "mdi:lightning-bolt-outline", "Energy sensor (optional)", "An energy sensor from any device", "open:charger-setup", "Energy sensor (optional)", "kwh meter sensor", ["Charger setup"]],
  ["charger-position", "mdi:swap-horizontal", "How does charging stop?", "Locked or Unlocked for a lock, On or Off for a switch", "open:charger-setup", "How does charging stop?", "stops charging when it is locked unlocked on off position", ["Charger setup"]],
  ["charger-mode", "mdi:play-circle-outline", "Dry run", "Off, Dry run or Live for the Charger limit", "open:charger-setup", "Dry run", "mode live off limit", ["Charger setup"]],
  ["charge-limit", "mdi:ev-plug-type2", "Charge target", "The charging target: None, or 50 to 100 %", "open:charge", "Charge target", "charge limit goal percent soc stop full legacy", ["Charge target"], "", ["charge_target"]],
  ["plan-full", "mdi:battery-charging-100", "Until full", "Charge plan with no end time", "open:plan", "Until full", "start only end time scheduled", ["Charge Plan"]],
  ["alerts-rules", "mdi:format-list-checks", "Notification rules", "Choose which alerts are sent and edit their wording", "open:alerts-rules", "Quick setup", "rules alerts events messages wording title text icon appearance buttons custom basic recommended", ["Alert Center"]],
  ["alerts-quiet", "mdi:weather-night", "Quiet hours", "Alerts wait until these hours end", "open:quiet", "Quiet hours", "silent night do not disturb sleep", ["Alert Center"]],
  ["alerts-live", "mdi:broadcast", "Live notifications", "Live charging, Live climate, Left open or unlocked", "open:live", "Live notifications", "ongoing live activity", ["Alert Center"]],
  ["alerts-phones", "mdi:cellphone", "Recipients", "The phones that receive the alerts", "open:alerts-delivery", "Phones", "phones mobile app recipients devices delivery who receives", ["Alert Center"]],
  ["alerts-language", "mdi:translate", "Notification language", "The language of phone notifications", "open:alerts-delivery", "Notification language", "language translation delivery", ["Alert Center"]],
  ["alerts-severity", "mdi:alert-circle-outline", "Severity", "Information, Important or Critical", "open:alerts-rules", "Custom alerts", "important critical information custom alerts", ["Alert Center"]],
  ["alerts-quick", "mdi:bell-badge-outline", "Quick alerts", "The alert shortcuts on the Overview", "open:alerts-rules", "Quick setup", "overview widget shortcuts tiles notifications", ["Alert Center"]],
  ["alerts-valet", "mdi:key-variant", "Valet", "Alerts while the car is handed over", "open:alerts-rules", "Valet", "valet handover handed over guard unlock openings distance battery", ["Alert Center"]],
  ["protection-battery", "mdi:battery-heart-outline", "Battery protection", "Minimum battery for preconditioning", "open:protection", "Battery protection", "minimum soc block start stop", ["Automation protection"]],
  ["protection-min", "mdi:battery-low", "Minimum battery", "Do not start preconditioning at or below this level", "open:protection", ["Minimum battery", "Battery protection"], "soc percent protect", ["Automation protection"]],
  ["protection-attempts", "mdi:repeat", "Start attempts", "Retry rules for a command the car did not confirm", "open:protection", "Start attempts", "retry attempts", ["Automation protection"], "", [], "adv-toggle"],
  ["protection-wait", "mdi:timer-sand", "Retry delay", "Retry rules for a command the car did not confirm", "open:protection", "Retry delay", "wait between attempts seconds", ["Automation protection"], "", [], "adv-toggle"],
  ["protection-answer", "mdi:timer-outline", "Verification time", "How long a command waits for the car", "open:protection", "Verification time", "wait for the car to answer retry timeout seconds", ["Automation protection"], "", [], "adv-toggle"],
  ["protection-age", "mdi:battery-clock-outline", "Battery reading age", "Battery and retry policies", "open:protection", "Battery reading age", "old stale soc seconds", ["Automation protection"], "", [], "adv-toggle"],
  ["comfort-seat", "mdi:car-seat-heater", "Seat heating", "Default seat heating for preconditioning", "open:comfort", ["Driver seat", "Passenger seat"], "seats heater comfort", ["Comfort defaults"]],
  ["comfort-wheel", "mdi:steering", "Steering wheel", "Default steering wheel heating", "open:comfort", "Steering wheel", "heater comfort", ["Comfort defaults"]],
  ["schedules-main", "mdi:calendar-clock", "Scheduled preconditioning", "Main switch for all schedules", "open:schedules", "Scheduled preconditioning", "timer climate heat cool schedule", ["Preconditioning"]],
  ["schedules-intelligent", "mdi:creation-outline", "Intelligent Climate", "Precondition only when needed", "open:schedules", "Scheduled preconditioning", "smart climate intelligent cabin temperature heating cooling heat cool auto conditional preconditioning schedule edit schedule", ["Preconditioning"]],
  ["maintenance-reminders", "mdi:bell-ring-outline", "Reminders", "Service reminders and intervals", "open:maintenance", "Reminders", "service interval mileage odometer", ["Maintenance setup"]],
  ["maintenance-record", "mdi:plus", "Record Service", "Record a service that was done", "open:record", "Record Service", "service history garage", ["Maintenance setup"], "admin"],
  ["data-export", "mdi:export", "Export JSON", "Download the charging data", "open:data", "Export JSON", "backup download json", ["Data management"]],
  ["data-backup", "mdi:database-arrow-down-outline", "Database backup", "A copy of the Companion database", "open:data", "Database backup", "backup restore", ["Data management"]],
  ["data-deleted", "mdi:delete-restore", "Deleted charges", "Restore a deleted charge", "open:data", "Deleted charges", "restore trash undelete", ["Data management"]],
  ["card-profile", "mdi:card-account-details-outline", "Card profile", "Layout, controls and preview", "open:card", "Card profile", "profile view duplicate new delete name", ["Card & appearance"], "", []],
  ["card-design", "mdi:palette-swatch-outline", "Design style", "Layout, controls and preview", "open:card", "Design style", "design mobile tablet energy minimal ultra", ["Card & appearance"], "", ["companion_design"]],
  ["card-width", "mdi:arrow-expand-horizontal", "Max width", "Layout, controls and preview", "open:card", "Max width", "width px size wide narrow", ["Card & appearance"], "", ["companion_width"]],
  ["app-rate", "mdi:update", "Data update rate", "Data update rate, card page and sidebar", "open:app", "Data update rate", "live 5 min 10 min refresh interval save readings", ["App"]],
  ["app-page", "mdi:page-layout-body", "Card page", "Data update rate, card page and sidebar", "open:app", "Card page", "full screen only the card profile design", ["App"]],
  ["app-sidebar", "mdi:page-layout-sidebar-left", "Sidebar", "Data update rate, card page and sidebar", "open:app", "Sidebar", "menu show deepal card", ["App"]],
  ["health-checks", "mdi:heart-pulse", "Diagnostics", "Checks, diagnostics and reports", "open:diagnostics", "Diagnostics", "health errors problems logs report", ["Health"]],
];

/* The Settings page destinations that exist beside the nine categories (see settingsEntries in the Control Center). */
const WORDS = {
  card: "layout appearance theme colour color style design customise customize studio tabs advanced preview look",
  charger: "wallbox charger limit stop sensor power energy switch lock feyree tuya device",
  tariffs: "price tariff cost electricity kwh location locations free charging currency profile",
  alerts: "notifications push phone alerts rules recipients quiet hours severity messages live notification appearance",
  protection: "battery protection retry minimum soc safety",
  comfort: "temperature heating seat steering wheel climate defaults",
  maintenance: "service intervals reminders mileage odometer garage",
  data: "backup export import database json history restore delete",
  app: "app integration global every car data update rate card page sidebar",
  quiet: "silent night sleep do not disturb",
  schedules: "preconditioning climate schedule timer pre heat pre cool temperature",
  charge: "target limit percent soc stop full",
  plan: "scheduled charging timer until full start time",
  energy: "charging costs sessions history kwh electricity",
  activity: "log timeline events history security",
  "location-setup": "map and trips vehicle location gps position zone where tracker device tracker enable disable display mode expandable popup hero summary configure settings vehicle car parked",
  location: "map and trips vehicle location gps position zone where parked home address vehicle car live read only",
  fuel: "petrol refuel refuelling fuel cost consumption litres",
  sessions: "charges history cost price kwh table grid",
  "battery-history": "battery level history graph soc petrol",
  record: "service garage maintenance history",
};

/* Earlier names of Card & appearance settings, by setting key: the old words still find them. */
const FORMER = {
  location_on: "map and trips", location_entity: "location entity", phone_tracker: "phone or tablet in the car",
  phone_car_sensor: "phone sensor that shows you are in the car", phone_car_value: "its value while you are in the car",
  location_mode: "expandable popup summary", location_hero: "hero map button in the vehicle image", location_hide: "hide when the location is unavailable",
};

/* Destinations that must outrank a read-only twin for the same words: the setting you can change comes before the page
   that only shows (Map & Trips settings before the Map & Trips window). */
const BOOST = { "location-setup": 600 };

/* All entries for the current user and vehicle.
   input: { dest: [[id, icon, title, text, act, status]] (the Settings page destinations),
            studio: DeepalS05Settings.catalog(config) | [], admin, fuel, t } */
function buildRegistry({ dest = [], studio = [], admin = false, fuel = true, t = x => x }) {
  const out = [], seen = new Set();
  const add = entry => { if (seen.has(entry.id)) return; seen.add(entry.id); out.push({ order: out.length, ...entry }); };
  for (const [id, icon, title, text, act] of dest) {
    if (id === "fuel" && !fuel) continue;
    add({ id: "ws:" + id, kind: "workspace", icon, title, text, path: ["Settings"], act, words: WORDS[id] || "", boost: BOOST[id] || 0 });
  }
  for (const [id, icon, title, text, act, find, words, via, flag, keys, fold] of NESTED) {
    if (flag === "admin" && !admin) continue;
    const parent = via.map(x => x);
    add({ id: "nested:" + id, kind: "setting", icon, title, text, path: ["Settings", ...parent], act, find, fold: fold || "", words: words || "", keys: keys || [] });
  }
  const tabIcon = { layout: "mdi:view-dashboard-outline", look: "mdi:palette-outline", controls: "mdi:gesture-tap-button", charge: "mdi:ev-plug-type2", vehicle: "mdi:car-side", advanced: "mdi:cog-outline" };
  const tabWords = { layout: "layout order sections arrange", look: "appearance theme colour color style", controls: "buttons controls", charge: "charging battery energy tile", vehicle: "vehicle car sensors", advanced: "advanced technical" };
  for (const row of studio) {
    const path = ["Settings", "Card & appearance", row.tabName, ...(row.head ? [] : [row.section])];
    add({
      id: "card:" + row.tab + ":" + row.section + ":" + (row.head ? "" : row.label), kind: row.head ? "section" : "setting", icon: tabIcon[row.tab] || "mdi:card-text-outline",
      title: row.label, text: row.note || "", path, act: "open:card", words: tabWords[row.tab] + " " + row.group + " " + (row.keys || []).join(" ").replace(/_/g, " ") + " " + (row.keys || []).map(key => FORMER[key] || "").join(" "),
      keys: row.keys || [],
      focus: { tab: row.tab, section: row.section, keys: row.keys || [], label: row.label, head: !!row.head },
    });
  }
  return out;
}

/* Query words, each with its synonym group (folded). */
function expand(word) {
  /* every group that has the word as one of its items (a phrase item such as "state of charge" matches only as a whole) */
  const groups = SYNONYMS.filter(list => list.some(item => fold(item) === word));
  return groups.length ? [...new Set(groups.flatMap(list => list.flatMap(item => fold(item).split(/\s+/))))] : [word];
}

function tier(text, word) {
  if (!text) return 0;
  const words = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (words.includes(word)) return 3;
  if (words.some(item => item.startsWith(word))) return 2;
  return text.includes(word) ? 1 : 0;
}

/* Ranked results: exact name, then a name that has the word, then keywords and synonyms, then the path, then the
   description. Every query word must match somewhere. Returns the entries, best first. */
function searchRegistry(entries, query, t = x => x) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const whole = words.join(" "), out = [];
  for (const entry of entries) {
    const title = fold(t(entry.title) + " " + entry.title), exact = [fold(t(entry.title)), fold(entry.title)].includes(whole);
    const text = fold(t(entry.text) + " " + entry.text), path = fold(entry.path.map(p => t(p) + " " + p).join(" ")), words2 = fold(entry.words || "");
    let score = exact ? 1000 : 0, ok = true;
    for (const word of words) {
      let best = 0;
      const own = [[title, [0, 500, 650, 800]], [words2, [0, 200, 260, 320]], [path, [0, 120, 150, 180]], [text, [0, 40, 60, 80]]];
      for (const [field, points] of own) best = Math.max(best, points[tier(field, word)]);
      for (const alt of expand(word)) { if (alt === word) continue; for (const [field, points] of own) best = Math.max(best, Math.round(points[tier(field, alt)] * 0.5)); }
      if (!best) { ok = false; break; }
      score += best;
    }
    if (!ok) continue;
    score += (entry.kind === "workspace" ? 60 : entry.kind === "section" ? 20 : 0) + (entry.boost || 0);
    out.push({ entry, score });
  }
  out.sort((a, b) => b.score - a.score || fold(a.entry.title).length - fold(b.entry.title).length || a.entry.order - b.entry.order);
  return out.map(item => item.entry);
}

export { buildRegistry, searchRegistry, NESTED, SYNONYMS, WORDS, fold };
