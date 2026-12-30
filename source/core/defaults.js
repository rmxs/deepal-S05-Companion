/* ───────────────────────── Defaults ───────────────────────── */
/* sections the Minimal / Ultra designs do not draw: shown greyed out in the Sections list, saved order and visibility stay untouched */
const DESIGN_UNUSED = { minimal: ["hero", "actions", "status", "stats", "costs"], ultra: ["hero", "actions", "status", "stats", "costs"] };
const SECTIONS = ["hero", "actions", "valet", "status", "charge", "curve", "stats", "location", "info", "costs", "reminder", "refuel"]; /* refuel: the refuelling strip of a plug-in hybrid (companion-refuel.js) */ /* diagnostics is no longer a section: warnings live on the top Diagnostics button */
/* Status is drawn on the vehicle image. In the Sections list it is its own tile, always directly after the Vehicle image tile: it is never dragged alone and moves with the image. */
const keepStatus = (list) => { const rest = list.filter((x) => x !== "status"), h = rest.indexOf("hero"); rest.splice(h < 0 ? rest.length : h + 1, 0, "status"); return rest; };
const SECTION_LABELS = {
  hero: "Vehicle image",
  actions: "Control buttons",
  valet: "Valet (while active)",
  status: "Status (on the image)",
  stats: "Temperature & battery",
  location: "Map & Trips",
  info: "Info",
  charge: "Charging (when plugged in)",
  costs: "Charging costs",
  reminder: "Charging reminder",
  refuel: "Refuelling (plug-in hybrid)",
  curve: "Charging curve (while charging)",
};
const HERO_SHOW_OPTS = [["name", "Name"], ["plate", "Plate"], ["range", "Total range"], ["cloud", "Cloud connection"], ["updated", "Last update"]];
const HERO_SPACE = { compact: [0, 0], standard: [8, 2.5], airy: [16, 5] }; // [top, bottom] as % of the card width
const TOP_BTN_IDS = ["bell", "view", "diag", "refresh"]; // the small buttons at the top right of the hero (left to right)
const TOP_BTN_LABELS = { diag: "Diagnostics", bell: "Notifications (bell)", view: "View switch (Car View)", refresh: "Refresh" };
const BUTTON_IDS = ["lock", "windows", "trunk", "climate", "precondition", "tires", "cabin", "flash", "honk", "find", "location", "departure", "trips", "valet"];
/* Optional buttons are off until the user switches them on. A list saved before a button existed does not name it, so it stays off there too. Valet is not optional: it is on by default and a saved list that does not know it gets it at the end, visible; a saved list that hides it keeps it hidden. */
const OPTIONAL_BUTTONS = ["departure", "trips"];
const BUTTON_LABELS = {
  lock: "Lock",
  windows: "Windows",
  trunk: "Trunk",
  climate: "Climate",
  precondition: "Preconditioning",
  tires: "Tyres",
  cabin: "Interior",
  flash: "Lights",
  honk: "Horn",
  find: "Lights + horn",
  location: "Map & Trips",
  departure: "Departure",
  trips: "Trips",
  valet: "Valet",
  refresh: "Refresh",
};

const AUTO_FUEL_RANGE = 940;
/* Card and Popup margins: the supported choices and the one effective-value fallback (mergeConfig, the card and the settings). */
const SPACING_CHOICES = ["none", "half", "normal"];
const spacingChoice = (value) => (SPACING_CHOICES.includes(value) ? value : "none");
const DEFAULTS = {
  prefix: "s05",
  name: "", // empty → device name from the integration (otherwise "Deepal S05")
  image_path: null, // folder with the hero photos (null = automatic)
  image_scale: 1.2,
  hero_space: "standard", // space around the car in the hero: compact (as before, 0 / 0) | standard (8 / 2.5) | airy (16 / 5)
  image_aspect: null,
  drive: "2wd", // 2wd | awd (four-wheel drive): chosen in setup and here; decides whether the AWD front gear oil is in the maintenance schedule
  powertrain: "auto", // auto (from the fuel sensors) | phev | ev (electric only)
  fuel_max: 0, // 0 = automatic hybrid full-tank range (940 km)
  confirm: ["unlock", "trunk", "windows", "lock", "climate"],
  confirm_temp: true, // asks before changing the temperature while the climate is off (the change turns it on)
  order: SECTIONS.slice(),
  hidden: ["charge", "costs"],
  buttons: BUTTON_IDS.slice(),
  buttons_hidden: OPTIONAL_BUTTONS.slice(),
  top_buttons: ["bell", "view", "diag", "refresh"], // order of the small buttons at the top right
  top_buttons_hidden: [],
  button_layout: "split", // split (main buttons + "More") | image (main buttons, "More" on the image) | imageall (all buttons in "More" on the image) | swipe (pages with dots) | grid (rows)
  climate_ui: "circle", // climate tile: steps (target with − / + and a small power button) | circle (classic: one big on/off circle) | dial (temperature ring around the on/off button)
  energy_ui: "ring", // Energy tile: ring (classic: two arcs in the corner) | gauge (half gauge) | liquid (reservoir with moving liquid) | rings (a whole ring each for battery and petrol)
  button_primary: 5, // split: how many buttons (from the start of the list) go in the main row
  buttons_more: "collapse", // split: collapse (hidden behind "More") | show
  button_labels: "status", // none | status | title | both
  button_size: "m", // s | m | l
  diag: null, // retired choice of warnings, kept so older profiles still load: the card always shows all
  diag_ignore: [], // retired: sensors dismissed in the old search for new sensors, kept so older profiles still load
  hero_show: ["name", "plate", "range", "cloud", "updated"], // what shows on the image: name, plate, range, cloud, updated
  info: ["odometer", "humidity", "charger_limit"],
  charge_cost_selector: true, // charging with the curve hidden: show the cost location selector until a location is saved
  info_order: ["odometer","outside_temp","inside_temp","humidity","fuel_level","fuel_volume","power_status","charge_status","charge_plan","charger_limit","next_service"],
  location_on: false, // Map & Trips: off by default, so an existing card never changes
  location_entity: "", // device_tracker of the car; empty = automatic discovery of the vehicle's own tracker
  phone_car_sensor: "", // the position from the phone in the car: a sensor of the phone ...
  phone_car_value: "", // ... the value that means "in the car" (e.g. CarPlay) ...
  phone_tracker: "", // ... and the phone's tracker. Used only while the car's own tracker gives no position
  location_mode: "expand", // what the card shows: expand (compact location strip) | popup (only the button that opens the window) | trips (Summary: place, time and the trips of the day)
  location_hero: false, // the map button in the vehicle image, next to any location_mode
  location_hide: false, // hide the part on the card, the button and the map button while there is no usable position
  info_custom: [], // [{entity, label, icon, unit, tap_action}]; long press always opens more-info
  entities: {},
  images: {},
  climate_on_mode: null,
  tire_min: 2.0, // bar — below this it is "low"
  tire_max: 3.5, // bar — above this it is "high"
  tire_unit: "bar", // bar | kPa | psi
  tire_check: "vehicle", // vehicle = only the vehicle's own warnings · limits = my own limits · both = both
  hero_style: "carview", // hero image: photo (your black photos) | carview (3/4 render in colour; translucent view with cable while charging)
  hero_view: "iso", // Car View hero view: iso (3/4) | top (from above); the button in the hero changes it per device
  car_color: "black", // car colour in the Car View images: black · blue · grey · silver · white
  hero_sky: "auto", // Car View background: off (plain black) · auto (default: photo by time of day; sun.sun if present) · neon (automatic Neon city photo) · neon-day · neon-afternoon · neon-night · morning · afternoon · evening · night
  car_costume: "auto", // Car View costume: auto (by the calendar in companion-costumes.js) · none · xmas · newyear · carnival · bunny · summer · halloween · ghost · tron
  car_side: "auto", // Car View 3/4 side: auto (shows the passenger side while only passenger-side doors/windows are open) | driver | passenger
  iso_wheels: "cover", // wheels in Car View: cover (20" with caps) · open (20" without caps) · pro (18")
  charge_style: "split", // above · beside · split · icons
  charge_target: 0, // Companion charging target in percent: 0 = off, 50–95 in 5 % steps and 96–100 in 1 % steps. The card shows it; with the Charger limit on, the backend stops the charger at it. 100 = full and never an early stop. It never changes the car's own limit
  charge_curve_gap: 15, // minutes: in the live curve a stop longer than this starts a new charge
  charge_curve_refresh: 5, // minutes: while charging, the end of the charging curve moves to now at least this often when the car reports nothing new
  charge_curve_missing: true, // Highlight Missing Data: lighter line and a tooltip across gaps between readings; false keeps one plain line
  plan_button: true, // clock button on the Energy tile that opens the charge plan window (shown only when the car has the schedule entities)
  energy_sheet: true, // tapping the Energy/Battery tile opens the history sheet (false = opens the sensor)
  charge_prompt_min_gain: 3, // battery percent a finished charge must add before it asks for a charging profile
  charge_prompt_recent: 10, // how many of the latest charges the profile reminder checks
  fuel_tank_l: 51, // plug-in hybrid tank in litres: turns the fuel level (%) into litres for refuelling detection
  refuel_source: "volume", // plug-in hybrid: the one fuel source of refuelling detection: "volume" (fuel volume sensor, litres) or "level" (fuel level % x tank)
  refuel_detection: true, // plug-in hybrid: detect petrol refuelling from the fuel volume and ask for its cost on the card (off: no detection; saved refuellings stay)
  charge_spike_jump: 20, // a single battery reading this many percent above the charge so far must be confirmed by the next one
  battery_kwh: 0, // battery capacity in kWh; 0 = automatic by vehicle type (PHEV 18.4 / electric 68.8); used for the kWh estimate of charges in the Energy sheet
  status_sub: "roll", // message under "Locked/Unlocked": off · roll (rolling) · ticker (rolling with dots)
  chg_roll: true, // in the Energy tile while charging: alternates "Charging now" ↔ time remaining (scrolls upward)
  air_t1: 22, air_t2: 24, // climate: up to t1 cool air, up to t2 mild, above that warm
  air_c1: "#8ec5ff", air_c2: "#ffcc3d", air_c3: "#ff7a2e", // air colours: cool · mild · warm
  show_customize: true,
  pending_fx: "arc", // effect on a control button while it waits for the car: arc | pulse | neon
  charge_fx: "flow_port", // charging effect on the car: flow_port | flow | port | sweep | none
  toasts: true, // messages on the screen
  card_padding: "none", // normal | half | none (edge-to-edge image)
  popup_padding: "none", // normal | half | none
  target_style: "wheel", // retired: wheel or bar in the climate window, which has one field now; kept so older profiles still load
  accent_color: "green", // green | blue | violet | amber | rose | cyan | lime | coral | orange: theme colour of the whole card
  toast_position: "bottom", // on the image: bottom | top (capsule)
  toast_duration: 5, // seconds
  lvl_red: "#f87171", lvl_orange: "#fb923c", lvl_yellow: "#facc15", lvl_green: "#34d399", // battery/fuel level colours
  notify_alert_level: "red", notify_ok_level: "green", notify_climate_level: "green", notify_charge_level: "green", // live notifications: which level colour (red | orange | yellow | green) each state uses
  bat_t1: 30, bat_t2: 50, bat_t3: 70, // battery %: below t1 red, t2 orange, t3 yellow, otherwise green
  fuel_t1: 10, fuel_t2: 25, fuel_t3: 40, // fuel % of the tank
};
