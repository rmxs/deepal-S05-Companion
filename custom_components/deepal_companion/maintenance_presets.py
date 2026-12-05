"""Factory maintenance schedule of the Deepal S05 (Changan), one dataset for the BEV and the PHEV.

Source: the official Changan Europe S05 user manuals, chapter "Maintenance and self-help" (BEV, printed pages 200-204; PHEV,
printed pages 180-184), checked page by page against the rendered tables. The manuals' symbols are kept apart:
I = inspection, A = adjustment, R = replacement. The words "recommended replacement" and "cleaning" come from the manual's
own sentences (spark plugs and engine air filter: replacement recommended; condenser and evaporator: cleaning recommended).

The tables list the points every 20,000 km or 12 months, whichever comes first; the points that are not every time
(every 40,000 km / 24 months, brake fluid, coolant) are written as their own interval. The normal schedule is the default;
`severe` is the PHEV manual's "Maintenance in difficult driving conditions" table (5,000 km or 3 months). The BEV manual
has no such table, so a BEV never uses the severe one: `severe_supported()` keeps it on its normal intervals, and its items
never borrow a PHEV severe interval. Every interval, normal or severe, is measured on the total odometer (the owner's
established policy), never on fuel kilometres.

User-approved interpretation (NOT a manufacturer clarification): the manual's warning box says the gear oils, cabin air filter,
condenser and evaporator are decided by distance alone, while the tables and the oil texts give years as well. The owner chose
time only for them: rear reduction gear oil 60 months (BEV), front reduction gear oil of an AWD BEV 36 months, front electric
transmission oil of a PHEV 36 months, cabin air filter 12 months, A/C condenser and evaporator cleaning 12 months. Their
mileage is never asked for. The manual itself gives 5 years / 100,000 km, 3 years / 60,000 km and "12 months or 20,000 km".
"""
from __future__ import annotations

# Actions a service record can state for one item (what was really done).
ACTIONS = ("inspected", "adjusted", "replaced", "cleaned", "serviced")
# Manual kinds an item can carry (what the schedule asks for).
KINDS = ("inspection", "adjustment", "replacement", "recommended_replacement", "cleaning", "service")
KIND_ACTION = {"inspection": "inspected", "adjustment": "adjusted", "replacement": "replaced",
               "recommended_replacement": "replaced", "cleaning": "cleaned", "service": "serviced"}

CATEGORIES = ("general", "engine", "drivetrain", "high_voltage", "brakes_wheels", "chassis", "electrical", "climate", "cooling")
CATEGORY_NAMES = {"general": "Service", "engine": "Petrol engine", "drivetrain": "Electric drivetrain",
                  "high_voltage": "High-voltage system", "brakes_wheels": "Brakes and wheels", "chassis": "Chassis and steering",
                  "electrical": "Electrical", "climate": "Air conditioning", "cooling": "Cooling"}

BEV, PHEV = "bev", "phev"
BOTH = (BEV, PHEV)


def _s(km=None, months=None):
    return {"km": km, "months": months}


def _item(ident, name, category, kinds, types, normal, severe=None, *, resets=None, time_only=False, awd=False, note=""):
    return {"id": ident, "name": name, "category": category, "kinds": list(kinds), "types": tuple(types), "normal": normal,
            "severe": severe, "resets": tuple(resets or sorted({KIND_ACTION[k] for k in kinds})), "time_only": time_only,
            "awd": awd, "note": note}


_I, _A, _R, _RR, _C, _S = "inspection", "adjustment", "replacement", "recommended_replacement", "cleaning", "service"
_STD = _s(20000, 12)
_SEV = _s(5000, 3)

PRESETS = [
    _item("general_service", "Annual service", "general", [_S], BOTH, _STD, resets=["serviced"],
          note="The periodic service of the manual. It does not reset the other items by itself."),
    # Petrol engine (PHEV only). Both schedules are measured on the total odometer, like every other item: the owner's
    # established policy, so the severe table is applied to total kilometres too.
    _item("engine_oil", "Engine oil", "engine", [_R], [PHEV], _STD, _s(5000, 6)),
    _item("engine_oil_filter", "Engine oil filter", "engine", [_R], [PHEV], _STD, _s(5000, 6)),
    _item("engine_air_filter", "Engine air filter", "engine", [_RR], [PHEV], _s(40000, 24), _s(2500, 3)),
    _item("spark_plugs", "Spark plugs", "engine", [_RR], [PHEV], _s(40000, 24), _s(10000, 6)),
    _item("engine_thermostat", "Engine thermostat", "engine", [_I], [PHEV], _STD),
    _item("fuel_system", "Fuel system", "engine", [_I], [PHEV], _STD,
          note="Fuel tank, fuel lines, connections and their clamps."),
    _item("carbon_canister", "Activated carbon canister", "engine", [_I], [PHEV], _STD),
    # Electric drivetrain
    _item("electric_drivetrain", "Electric drivetrain", "drivetrain", [_I], BOTH, _STD,
          note="Drive system connections, earthing and mounting bolts, cooling system, gearbox surface and breather."),
    _item("rear_reducer_oil", "Rear reduction gear oil", "drivetrain", [_R], [BEV], _s(None, 60), time_only=True,
          note="Manual: every 5 years or 100,000 km. User-approved time-only interpretation: 60 months."),
    _item("front_reducer_oil_awd", "Front reduction gear oil (AWD)", "drivetrain", [_R], [BEV], _s(None, 36), time_only=True, awd=True,
          note="Manual: every 3 years or 60,000 km, four-wheel-drive models only. User-approved time-only interpretation: 36 months."),
    _item("front_em_transmission_oil", "Front electric transmission oil", "drivetrain", [_R], [PHEV], _s(None, 36), time_only=True,
          note="Manual: every 3 years or 60,000 km. User-approved time-only interpretation: 36 months."),
    # High-voltage system
    _item("hv_wiring", "High-voltage wiring", "high_voltage", [_I], BOTH, _STD,
          note="Connection bolts and terminals, harness surface."),
    _item("hv_battery", "High-voltage battery", "high_voltage", [_I], BOTH, _STD,
          note="Battery pack surface and mounting bolts."),
    _item("battery_insulation", "Battery insulation", "high_voltage", [_I], BOTH, _STD),
    _item("battery_cell_voltage", "Battery cell voltage difference", "high_voltage", [_I], BOTH, _STD),
    # Brakes and wheels
    _item("brake_fluid", "Brake fluid", "brakes_wheels", [_R], BOTH, _s(40000, 24)),
    _item("brake_pads_discs", "Brake pads and discs", "brakes_wheels", [_I], BOTH, _STD, _SEV),
    _item("brake_lines", "Brake lines", "brakes_wheels", [_I], BOTH, _STD),
    _item("tyres", "Tyres", "brakes_wheels", [_I, _A, _R], BOTH, _STD,
          resets=["inspected", "adjusted", "replaced"],
          note="Manual: inspection and adjustment; from the second service on also replacement as needed."),
    _item("wheels_nuts", "Wheels and wheel nuts", "brakes_wheels", [_I], BOTH, _STD),
    # Chassis and steering
    _item("steering_system", "Steering system", "chassis", [_I], BOTH, _STD, _SEV,
          note="Steering gear, tie rods and tie rod ends, boots."),
    _item("suspension_bolts", "Suspension bolts and joints", "chassis", [_I], BOTH, _STD, _SEV),
    _item("drive_axle_boot", "Drive axle and protective boot", "chassis", [_I], [PHEV], None, _SEV,
          note="Only in the manual's difficult-conditions table."),
    _item("front_ball_joint", "Front suspension ball joint", "chassis", [_I], [PHEV], None, _SEV,
          note="Only in the manual's difficult-conditions table."),
    _item("handbrake", "Handbrake", "chassis", [_I], [PHEV], None, _SEV,
          note="Only in the manual's difficult-conditions table."),
    # Electrical
    _item("electrical_lighting", "Electrical connections and lighting", "electrical", [_I], BOTH, _s(40000, 24)),
    # Air conditioning
    _item("cabin_filter", "Cabin air filter", "climate", [_I, _R], BOTH, _s(None, 12), time_only=True, resets=["replaced"],
          note="Manual table: inspect or replace at every service. User-approved time-only interpretation: 12 months."),
    _item("ac_condenser", "A/C condenser", "climate", [_C], BOTH, _s(None, 12), time_only=True,
          note="Manual: cleaning recommended every 12 months or 20,000 km. User-approved time-only interpretation: 12 months."),
    _item("ac_evaporator", "A/C evaporator", "climate", [_C], BOTH, _s(None, 12), time_only=True,
          note="Manual: cleaning recommended every 12 months or 20,000 km. User-approved time-only interpretation: 12 months."),
    _item("ac_system", "Air conditioning system", "climate", [_I], BOTH, _s(40000, 24),
          note="Refrigerant quantity, compressor, dryer, refrigerant pipes and connections."),
    # Cooling
    _item("coolant", "Coolant", "cooling", [_R], BOTH, _s(80000, 36), note="Manual: replace every 3 years or 80,000 km."),
    _item("cooling_hoses", "Cooling system hoses", "cooling", [_I, _A], BOTH, _s(40000, 24)),
]
BY_ID = {item["id"]: item for item in PRESETS}
assert len(BY_ID) == len(PRESETS)


def schedule(item, severe):
    """The factory schedule that applies: the severe one when asked and the item has one, else the normal one; None when the
    item does not exist in that mode (the severe-only items of the PHEV manual)."""
    chosen = item["severe"] if severe and item["severe"] else item["normal"]
    return dict(chosen) if chosen else None


def severe_supported(powertrain):
    """Only the PHEV manual has a "Maintenance in difficult driving conditions" table. The BEV manual has none, so a BEV
    keeps its normal intervals: PHEV severe intervals are never applied to shared BEV items."""
    return powertrain == PHEV


def applicable(item, powertrain, awd):
    if powertrain not in item["types"]:
        return False
    return not item["awd"] or bool(awd)
