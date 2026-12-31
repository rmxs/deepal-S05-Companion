"""Constants for Deepal Companion."""
DOMAIN = "deepal_companion"
VERSION = "2.3.0"
FRONTEND_REVISION = "20261231-36"
# The single query every served frontend URL carries (loader, panels, Lovelace resources). The build writes the same
# version and revision into the bundled files, so a revision change always produces new URLs.
FRONTEND_QUERY = f"?v={VERSION}&rev={FRONTEND_REVISION}"
SIGNAL = f"{DOMAIN}_updated"
PLAN_SIGNAL = f"{DOMAIN}_plan_updated"
CAR_LOG_SIGNAL = f"{DOMAIN}_car_log_updated"
FRONTEND_URL = f"/{DOMAIN}/frontend"
PANEL_URL = "deepal-companion"
CARD_PANEL_URL = "deepal-companion-card"  # page that shows only the card
UPDATE_RATES = (0, 300, 600)  # seconds between saved readings and notification refreshes: 0 = live (every change), 5 or 10 minutes


def update_floor(runtime):
    """The data update rate chosen by the user, in seconds (0 = live). Anything unknown counts as live."""
    value = getattr(getattr(runtime, "hub", None), "update_rate", 0)
    return value if type(value) is int and value in UPDATE_RATES else 0


# Vehicle entities. The entity id follows the Home Assistant language (e.g. Spanish names), but the Deepal integration
# gives every entity a fixed translation_key. Same table as TK_SPECIAL/tkOf in source/card.js: keep both in step.
DEEPAL_PLATFORM = "deepal"
TK_SPECIAL = {
    "binary_sensor.cloud_connection": "connected", "binary_sensor.key_fob_battery_low": "key_battery_low",
    "sensor.remaining_charge_time_h_mm": "remaining_charge_time_formatted", "sensor.charging_type": "charge_mode",
    "button.flash_lights_and_honk": "flash_and_honk", "sensor.climate_fan_level": "fan_level",
    "binary_sensor.tire_pressure_warning": "warning_tpms", "binary_sensor.abs_warning": "warning_abs",
    "binary_sensor.brake_warning": "warning_brake", "binary_sensor.brake_fluid_warning": "warning_brake_fluid",
    "binary_sensor.power_steering_warning": "warning_eps", "binary_sensor.power_limit_warning": "warning_power_limit",
    "binary_sensor.power_system_warning": "warning_power_system",
    "binary_sensor.traction_battery_low_warning": "warning_traction_battery_low",
    "binary_sensor.12_v_battery_warning": "warning_12v_battery", "binary_sensor.airbag_warning": "warning_airbag",
    "switch.charge_schedule_to_full": "charge_schedule_full",
}
_CORNERS = ("front_left", "front_right", "rear_left", "rear_right")
_CORNER_PARTS = ("tire_pressure", "tire_alarm", "window_open", "window_opening", "seat_heating_level", "seat_ventilation_level")


def translation_key_of(logical):
    """The Deepal translation_key behind a logical id such as "sensor.inside_temperature"."""
    if logical in TK_SPECIAL:
        return TK_SPECIAL[logical]
    name = logical.split(".", 1)[-1]
    for corner in _CORNERS:
        if name.startswith(corner + "_"):
            rest = name[len(corner) + 1:]
            if rest in _CORNER_PARTS:
                return rest + "_" + corner
            if rest == "door":
                return "door_" + corner
    return name


def expected_entity(config, logical):
    """The English entity id: "sensor.inside_temperature" -> "sensor.<prefix>_inside_temperature"."""
    return logical.replace(".", "." + (config or {}).get("prefix", "s05") + "_", 1)


def vehicle_entity(runtime, logical):
    """The car's entity for a logical id, through the vehicle's shared resolver (VehicleRuntime.resolve_entity).
    Without a running vehicle: the user's mapping, else the English entity id."""
    resolver = getattr(runtime, "resolve_entity", None)
    if callable(resolver):
        return resolver(logical)
    config = getattr(runtime, "config", None) or {}
    return config.get("entities", {}).get(logical) or expected_entity(config, logical)


# What the car looks like: one car, so the same in every display profile. Profiles keep a shadowed copy
# of these from before they were shared; Database.config() falls back to the oldest copy until a vehicle value is saved.
VIEW_LOOK_KEYS = ("car_color", "iso_wheels", "hero_style", "hero_sky", "car_costume", "car_side", "image_path", "images")
SHARED_KEYS = frozenset({
    "prefix", "entities", "powertrain", "drive", "battery_kwh", "fuel_max",
    "charge_prompt_min_gain", "charge_prompt_recent", "charge_spike_jump",
    "refuel_detection",  # petrol refuelling detection of a plug-in hybrid (refuel.py)
    "refuel_source",  # the one fuel source of refuelling detection: "volume" (litres, default) or "level" (fuel level % x tank)
    "fuel_tank_l",  # tank capacity in litres: turns the fuel level (%) into litres for refuelling detection
    "charge_target",  # one car, one charger limit: every profile and the limiter see the same target
    "phone_car_sensor", "phone_car_value", "phone_tracker",  # the car's position from the phone inside it (phone_position.py)
    *VIEW_LOOK_KEYS,
})
# Visibility of card sections lives only in the profile's `hidden` list (the card's default is ["charge", "costs"]).
DEFAULT_HIDDEN = ("charge", "costs")
FLAG_SECTIONS = (("charge_curve", "curve"), ("charging_reminder", "reminder"), ("charging_cost", "costs"))
# User settings (card Settings): defaults and allowed ranges, shared by the API and the backend.
DEFAULT_PROMPT_MIN_GAIN = 3  # battery percentage points a charge must add before it asks for a profile
DEFAULT_PROMPT_RECENT = 10  # latest charges the profile reminder looks at
DEFAULT_SPIKE_JUMP = 20  # one reading this far above the charge so far waits for confirmation
RANGES = {"charge_prompt_min_gain": (0, 100), "charge_prompt_recent": (1, 20), "charge_spike_jump": (5, 50), "charge_target": (0, 100),
          "fuel_tank_l": (20, 120)}
# The card's other numeric settings (NUM_RANGE in source/card.js holds the same limits; a test compares them).
CARD_RANGES = {"charge_curve_refresh": (1, 60), "charge_curve_gap": (1, 120), "image_scale": (0.5, 3),
               **{"%s_t%d" % (kind, step): (0, 100) for kind in ("bat", "fuel") for step in (1, 2, 3)}}
# The one product rule for a new Companion charging target. 0 = off. 100 = full: a valid target that can never stop
# the charger before the car is full. New writes outside this set are refused. A value stored by an older version
# (45, 77, 91, …) keeps the meaning it had then, so an upgrade never silently disables a working charger limit.
CHARGE_TARGET_MIN, CHARGE_TARGET_MAX, CHARGE_TARGET_STEP = 50, 100, 5
# The top of the range is finer: from 95 % on, every 1 % is a target (96, 97, 98, 99, 100), because a full battery
# is where one percent matters. Up to 95 % the steps stay 5 %.
CHARGE_TARGET_FINE_FROM, CHARGE_TARGET_FINE_STEP = 95, 1
SETTING_CONSTRAINTS = {"charge_target": {"min": CHARGE_TARGET_MIN, "max": CHARGE_TARGET_MAX,
                                        "step": CHARGE_TARGET_STEP, "fine_from": CHARGE_TARGET_FINE_FROM,
                                        "fine_step": CHARGE_TARGET_FINE_STEP, "off": 0}}


def valid_charge_target(value):
    """True for the only accepted new Companion targets: 0, 50–95 in steps of 5, or 96–100 in steps of 1 (integer)."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    if value == 0:
        return True
    if not (float(value).is_integer() and CHARGE_TARGET_MIN <= value <= CHARGE_TARGET_MAX):
        return False
    if value >= CHARGE_TARGET_FINE_FROM:
        return (value - CHARGE_TARGET_FINE_FROM) % CHARGE_TARGET_FINE_STEP == 0
    return (value - CHARGE_TARGET_MIN) % CHARGE_TARGET_STEP == 0


def stored_charge_target(value):
    """The target a stored value acts on: 0 = off, 1–99 = a limit (including values saved by older versions), 100 = full.

    Invalid values (negative, over 100, fractional, text) read as 0. This function is deliberately wider than
    valid_charge_target: the wider set is for existing data only, never for a new save."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return 0
    if not float(value).is_integer() or not 0 <= value <= 100:
        return 0
    return int(value)


def normalise_charge_target(value):
    """The target the charger limit and the alerts act on. Legacy values keep their enforcement."""
    return stored_charge_target(value)


def legacy_charge_target(value):
    """True for a stored limit that the old range allowed but a new save refuses (45, 77, 91, …)."""
    target = stored_charge_target(value)
    return bool(1 <= target <= 99 and not valid_charge_target(target))
ENERGY_KEYS = {
    "batt": "sensor.battery_level", "ac": "sensor.ac_charge_current",
    "dc": "sensor.dc_charge_current", "odo": "sensor.total_odometer",
    "pow": "sensor.power_status", "fuel": "sensor.fuel_level",
    "charging": "binary_sensor.charging", "plug": "binary_sensor.charger_plugged",
    "volume": "sensor.fuel_volume",
    "cloud": "binary_sensor.cloud_connection",
}
DEFAULT_PROFILES = [
    {"id": "home", "name": "Home", "price": None, "free": False, "source": "battery", "entity": "", "efficiency": 90},
    {"id": "work", "name": "Work", "price": None, "free": True, "source": "battery", "entity": "", "efficiency": 90},
    {"id": "free", "name": "Free", "price": None, "free": True, "source": "battery", "entity": "", "efficiency": 90},
    {"id": "ionity", "name": "Ionity", "price": None, "free": False, "source": "battery", "entity": "", "efficiency": 90},
    {"id": "public", "name": "Public", "price": None, "free": False, "source": "battery", "entity": "", "efficiency": 90},
]
