const OPEN_ITEMS = [
  ["binary_sensor.front_left_door", "Front left door"],
  ["binary_sensor.front_right_door", "Front right door"],
  ["binary_sensor.rear_left_door", "Rear left door"],
  ["binary_sensor.rear_right_door", "Rear right door"],
  ["binary_sensor.front_left_window_open", "Front left window"],
  ["binary_sensor.front_right_window_open", "Front right window"],
  ["binary_sensor.rear_left_window_open", "Rear left window"],
  ["binary_sensor.rear_right_window_open", "Rear right window"],
  ["binary_sensor.hood", "Bonnet"],
  ["binary_sensor.trunk", "Trunk"],
];
// [key, label, icon, severity: r = red when active (critical), y = amber (warning)]
const DIAG = [
  ["binary_sensor.airbag_warning", "Airbag", "airbag", "r"],
  ["binary_sensor.abs_warning", "ABS", "abs", "y"],
  ["binary_sensor.brake_warning", "Brakes", "brake", "r"],
  ["binary_sensor.brake_fluid_warning", "Brake fluid", "fluid", "r"],
  ["binary_sensor.12_v_battery_warning", "12V battery", "battery12", "y"],
  ["binary_sensor.traction_battery_low_warning", "Low traction battery", "battery", "y"],
  ["binary_sensor.power_system_warning", "Power system", "evfault", "r"],
  ["binary_sensor.power_limit_warning", "Power limited", "turtle", "y"],
  ["binary_sensor.power_steering_warning", "Power steering", "steering", "y"],
  ["binary_sensor.tire_pressure_warning", "Tyre pressure", "tirealert", "y"],
  ["binary_sensor.front_left_tire_alarm", "Front left tyre", "tirealert", "y"],
  ["binary_sensor.front_right_tire_alarm", "Front right tyre", "tirealert", "y"],
  ["binary_sensor.rear_left_tire_alarm", "Rear left tyre", "tirealert", "y"],
  ["binary_sensor.rear_right_tire_alarm", "Rear right tyre", "tirealert", "y"],
  ["binary_sensor.key_fob_battery_low", "Key battery", "key", "y"],
];
// Ready-made "info" items: id → [key, label, icon, decimals]
const INFO_ITEMS = {
  odometer: ["sensor.total_odometer", "Odometer", "road", 0],
  outside_temp: ["sensor.outside_temperature", "Outside", "thermo", 1],
  inside_temp: ["sensor.inside_temperature", "Inside", "thermo", 1],
  humidity: ["sensor.cabin_humidity", "Humidity", "drop", 0],
  fuel_level: ["sensor.fuel_level", "Fuel", "fuel", 0],
  fuel_volume: ["sensor.fuel_volume", "Petrol", "fuel", 0],
  power_status: ["sensor.power_status", "Power", "engine", null],
  charge_status: ["sensor.charge_status", "Charging", "plug", null],
  charge_plan: ["switch.charge_schedule", "Charge plan", "plan", null], /* tap opens the charge plan window */
  charger_limit: ["sensor.charger_limit", "Charger limit", "bolt", null], /* not an entity: a tile built by _clTile, drawn only while the charger limit is on */
  next_service: ["sensor.next_service", "Next Service", "wrench", null], /* not an entity: calculated by the backend (maintenance.py), drawn from deps.maintenance() */
};
const INFO_IDS = Object.keys(INFO_ITEMS);

const OTHER_KEYS = [
  "lock.doors", "sensor.battery_level", "sensor.remaining_range", "sensor.fuel_range", "sensor.inside_temperature",
  "sensor.last_updated", "sensor.remaining_charge_time_h_mm", "sensor.ac_charge_current", "sensor.charge_current",
  "sensor.dc_charge_current", "sensor.charging_type", "sensor.license_plate", "binary_sensor.charging",
  "binary_sensor.charger_plugged", "binary_sensor.cloud_connection", "binary_sensor.position_lamp",
  "binary_sensor.low_beam", "binary_sensor.high_beam", "sensor.front_left_window_opening", "sensor.front_right_window_opening", "sensor.rear_left_window_opening", "sensor.rear_right_window_opening", "binary_sensor.left_turn_signal", "binary_sensor.right_turn_signal", "binary_sensor.climate_on", "cover.windows", "cover.trunk",
  "climate.cabin_climate", "button.honk_horn", "button.flash_lights", "button.flash_lights_and_honk",
  "button.refresh_vehicle_data", "switch.steering_wheel_heating",
  "binary_sensor.steering_wheel_heater",
  ...["front_left", "front_right", "rear_left", "rear_right"].flatMap((p) => [`sensor.${p}_tire_pressure`]),
  ...["front_left", "front_right"].flatMap((p) => [`number.${p}_seat_heating_level`, `number.${p}_seat_ventilation_level`]),
];
