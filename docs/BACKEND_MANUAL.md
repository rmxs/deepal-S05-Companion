# Companion backend manual

How to set up the integration, where every backend setting is, and what each one does. The card screens themselves are in the [User guide](USAGE.md); every setting with its full text is in the [Settings reference](SETTINGS.md).

## 1. Install and add the car

1. Install `deepal_companion` with HACS, or copy `custom_components/deepal_companion` into your Home Assistant configuration folder.
2. Restart Home Assistant.
3. Open **Settings → Devices & services → Add integration → Deepal Companion**.
4. Choose the Deepal Alternative vehicle and the sensors. Companion suggests the sensors it finds; you can change them later.
5. Add the card to a dashboard. The Control Center and the card page are served by the integration.

The backend keeps your settings, charges, refuellings and receipts when you update. A database change always has a migration.

## 2. Where the settings are

There are three levels.

| Level | Where | Who can change it |
| --- | --- | --- |
| Integration | Control Center → **Settings** → the integration section | Administrator |
| Card profile | Control Center → **Settings**, then a card profile → **Card & appearance** | Any user with the profile |
| Per user | The Alert Center, the period selectors, the notification list | Each Home Assistant user |

A card profile holds the look and the behaviour of one card. The integration settings apply to every car and every card.

## 3. Integration settings

| Setting | Default | What it does |
| --- | --- | --- |
| **Data update rate** | Live | How often Companion saves the car's readings and refreshes live notifications. **Live**: every change the car reports. **5 min** or **10 min**: a reading is saved at most once in that time, so storage grows slower and charts are coarser. A change that arrives sooner is saved later, not lost. |
| **Notification language** | Automatic | The language of every notification Companion writes. **Automatic** follows the Home Assistant language. You can pick English, Greek, German, Spanish or Italian. Texts you write yourself are sent as written. |
| **Card page in the sidebar** | Off | Shows the card-only page in the Home Assistant sidebar. The page always stays reachable by its address. |
| **Update rate of the car itself** | — | Not a Companion setting. It belongs to the Deepal Alternative integration (300 seconds by default, faster with its live connection). |

## 4. Vehicle settings

These live in a card profile under **Vehicle** and **Advanced**.

| Setting | Default | What it does |
| --- | --- | --- |
| **Vehicle type** | Automatic | **Automatic** reads the fuel sensors. **Plug-in hybrid** and **Electric** set it by hand. An electric car has no petrol figures, no fuel range and no refuelling action. A missing petrol reading shows a dash and does not change the type. |
| **Entity prefix** | `s05` | The start of your entity names, for example `sensor.s05_battery_level`. Change it if your entities use another prefix. |
| **Battery capacity** | Automatic | 18.4 kWh for a plug-in hybrid, 68.8 kWh for an electric car. Set a value in kWh to override it. It is used for the energy estimate of a charge. |
| **Fuel tank** | 51 L | The tank of a plug-in hybrid. It turns the fuel level (%) into litres for refuelling detection. |
| **Drive** | Two-wheel drive | Chooses whether the AWD front gear oil appears in the maintenance schedule. |
| **Sensors** | Suggested | The entity for each reading: battery, range, odometer, charger current, fuel and so on. Discovery fills them; you can replace any one. |

## 5. Charging settings

| Setting | Default | What it does |
| --- | --- | --- |
| **Charging target** | Off | Off, or 50–100 % (steps of 5 up to 95, then steps of 1). The card shows it. With the Charger limit on, the backend stops the charger at this level. 100 % means full and never stops early. It never changes the car's own limit. |
| **Charger limit** | Off | The backend watches the battery and stops the charge at the target. It needs the charger switch entity. **Resume** lets the car charge normally again. |
| **Charging on the card** | Hidden | The **Charging (when plugged in)** section. Turn it on in **Sections** to show the charging block while the car is plugged in. |
| **Energy tile** | Ring | The look of the battery tile: ring, half gauge, liquid or two rings. |
| **Energy sheet** | On | Tapping the battery tile opens the Energy and Costs window. Off sends you to the raw sensor. |
| **Charging curve** | Shown | The curve while charging. **Highlight missing data** draws gaps between readings. A stop longer than 15 minutes starts a new charge. |
| **Charging reminder** | On | After a finished charge that added at least 3 %, Companion asks for the charging location. It looks at the 10 latest charges. |
| **Charging detected reminder** | — | The test button sends the reminder once, without a real charge. |

## 6. Refuelling (plug-in hybrid only)

| Setting | Default | What it does |
| --- | --- | --- |
| **Detection** | On | Companion detects a refuelling from the fuel volume and asks for its cost on the card. Off stops new detection; saved refuellings stay. |
| **Fuel source** | Volume sensor | **Volume** uses the litre sensor. **Level** uses the fuel level (%) × tank. Use level only when there is no litre sensor. |

## 7. Money settings

| Setting | Default | What it does |
| --- | --- | --- |
| **Charging profiles & tariffs** | — | A location with a price per kWh, a free flag, or a total paid. A session with a profile gets a backend price. |
| **Receipts** | — | Enter a total paid or a price per kWh for one charge. The total wins if you enter both. |
| **Currency** | Home Assistant currency | Prices use your Home Assistant currency. A refuelling in another currency is kept with its own currency and is never added to the total. |
| **Cost per kilometre** | Not a setting | The backend month total divided by the month's odometer distance. It is hidden when the total is unknown or has unpriced items. It is the only derived money figure. The distance comes from everything that was measured: see [Renamed sensors](#renamed-sensors). |
| **Free, not priced** | Not a setting | Free is a confirmed 0. Not priced is unknown and is never shown as 0. |

## 8. Periods and history

The Energy window has **Week**, **Month** and **Custom** for its History and Costs. **Custom** opens a calendar with a **From** and a **To** date, the number of days, and **Cancel** and **Apply**.

- Both days count. Future dates are refused. Apply stays off until the range is valid.
- The dates are Home Assistant calendar days, so clock changes, leap days and year ends are handled.
- A range can cover at most three years. The archive does not keep more, so no data is invented.
- No data is requested while you edit. One request follows **Apply**.
- The period is saved to your Home Assistant account, for each car.

### Trips

Companion works out the trips of the car from the readings it already saves. Nothing about a trip is stored, no request goes to the car, and it works for cars with and without a position.

- A stop of up to 10 minutes is part of the trip, and up to 20 minutes while the car stays switched on. The stop counts from the last metres driven, also when the car repeats the same kilometres while it stands. A charge or a detected refuelling ends the trip.
- Moves under 0.5 km are not listed. A trip belongs to the day it started on, in the Home Assistant time zone.
- The distance is the car's own odometer. An odometer that runs backwards or jumps is not counted as distance.
- A figure the car did not report stays empty; it is never shown as 0. A trip with a stretch nobody recorded is marked.
- After an entity is renamed, older trips stay: see [Renamed sensors](#renamed-sensors). Trips found only by the odometer's values have no battery or fuel figures, and they start at their first metres.
- The average use is given only when it means something: electricity from 5 battery points and 5 km, petrol from 2 L and 10 km, each divided by all kilometres of the trip. A trip that used both has both figures. While the petrol of a plug-in hybrid is unknown there is no average. It comes from the battery level and the battery capacity setting, so it is an estimate.

**Trip lines on the map** are separate and off. An administrator turns them on for each car, and only a car whose own integration reports a position has the switch. A phone or a person is never read. While it is on, the positions of a drive are saved, thinned, for 90 days; a parked car saves nothing. Each position is saved with its source, the car or the phone in it. Off stops saving and keeps what exists. The data update rate does not apply to them.

### Renamed sensors

Saved readings keep the name the sensor had then, and they are never rewritten. Companion follows the sensor itself, not its name, so a new name or another Home Assistant language loses nothing.

- A sensor of the car is recognised by the fixed key its integration gives it. Any other sensor, such as a charger meter, is recognised by its integration and unique id. A sensor without a registry entry (some YAML sensors) has only its name.
- The names are compared each time the entity mapping is rebuilt, also at the start, so a rename made while Companion was not running is found. Distances, trips, the Energy window, the fuel average, refuelling detection and charge curves read all names together.
- Another sensor you choose in the settings is not a rename. Its readings are never joined with those of the old one.
- A charging profile follows its renamed meter. Past charges keep the id and the price they were saved with.
- **Renames from before version 2.1.4** were not noted. Only the odometer is found again, by its values: an older sensor of the same car counts when it stopped before the new one began, Home Assistant has no state for it any more, it uses the same unit, never fell, rose mainly while the car was not charging, and ended at most 25 km below the first new value. When two fit at the same time, neither is used. The other sensors begin with their present name.

**The distance of a period** is read from the archive, then from the recorder, and then from Home Assistant's long-term statistics. The statistics are used only for a time around the start or the end of the period that the other two do not cover, for example before Companion was installed. They have one value for each hour. A distance in miles is converted. What nobody measured stays empty.

The Energy window does not use these statistics: they hold no battery level that matches, and kilometres without the battery would give a wrong consumption for the day. For the same reason, kilometres under an older name are left out there when the battery level of that time was not saved.

The fuel average uses the statistics for a refuelling from before the archive. It stays empty when the hour of the refuelling leaves more than 5% of the distance open.

## 9. Notifications and preconditioning

Both have their own guides: [Notifications](NOTIFICATIONS.md) and [Preconditioning](PRECONDITIONING.md). The settings sit in the Alert Center and in the card profile; the fixed delays that protect against false alarms are listed in the [Settings reference](SETTINGS.md#fixed-times).

### Departure, one time

"I leave at 7:30", once: the car is charged to a target and the cabin is warm or cool at that time. Nothing is sent to the car before you press **Prepare**. There is no weekly or daily repetition.

- **The charge plan is borrowed.** The car holds one daily plan and has no one-time plan. Companion remembers your normal plan, sends a temporary one, and puts the normal one back 5 minutes after the departure, or at once when you cancel. When your normal plan already does the job, or the plan is off and something else stops the charge, nothing is sent.
- **Your own change always wins.** The normal plan goes back only while the car still holds the temporary plan. If you change the plan in the Deepal app, in the car or in Companion, yours stays and the remembered one is forgotten.
- **When the car refuses**, putting the plan back is tried 7 times over about 4 hours. Then you get a message with your normal plan, and you can still put it back with one press.
- **What stops the charge:** the Charger limit when it is live, the car's own charge limit when it has one, or a full battery at 100 %. If none of them can, the end time of the temporary plan stops it, so the level can be a little off. A lower Charger limit is not raised.
- **How long it takes** comes from up to 8 of your latest steady charges of the same kind (the last 180 days), point by point, so the slow end is included. Without such charges it comes from the power the charger shows, and otherwise from the battery capacity and a household socket (2.3 kW). A margin of 10, 20 or 25 % is added. When the battery level is unknown, or for fast charging that was never seen, there is no figure.
- **When it starts:** at the start of your normal plan if that is early enough, otherwise right away.
- **The cabin** starts 15 minutes before, through [Preconditioning](PRECONDITIONING.md) with its checks, tries and battery protection. If the climate is already on, or you stopped it in the 15 minutes before, it is left alone. The driver's seat heating is part of this start, so it needs the cabin switched on.
- **A plan set in the Deepal app or in the car** may not be changeable from Home Assistant. Then only the cabin part is offered. A plan that cannot be read completely is never replaced.
- **After a restart of Home Assistant** no command is repeated. If the departure time has passed, only the normal plan goes back.
- **One active charge plan (S05).** The car can keep an older plan on behind a new one. After every plan that is saved from Home Assistant (by you, by a departure, or the normal plan going back), the car's list is read again. Only when the new plan is in that list and has been confirmed are the older plans that are still on deleted, once. Plans that are off stay. Nothing is deleted when the list is missing or unclear, when a plan has no usable id, or when somebody asked for another plan in the meantime. If an older plan is still on afterwards, one message is sent and nothing more is tried. Each step is in the plan activity of Health. A plan saved in the Deepal app or in the car never starts this.
- **Opening the plan window** (operation `plan_read`) asks the car integration for its present list, at most once in 30 seconds. It needs read access only, sends no command and does not wake the car.
- **Messages** (cable not plugged in, plan not sent or not confirmed, charging not started, normal plan not put back, an older plan still on) go to the phones of your alerts and follow their quiet hours and main switch, like the Charger limit's.
- Cancel a departure before you remove or disable Companion: only Companion knows your normal plan.

## 10. Data, backup and recovery

- Charges, refuellings, deleted charges, notification history and per-user preferences are in `.storage/deepal_companion.sqlite`.
- Charging profiles and receipts are in your Home Assistant user data, so each user keeps their own.
- A charge you delete can be restored for 30 days.
- Saved trip lines are private. They are in the database only: never in a log, an export, the diagnostics, Health or a notification. A user sees them only with read access to the car's position entity. **Delete** removes them all at once and overwrites them in the file, and removing the car from Home Assistant deletes its lines too.
- The database backup is a complete copy beside the database, so it holds the saved trip lines like everything else. Deleting the lines also removes them from that copy. Copies you made elsewhere, and Home Assistant's own backups, still have them.
- This version changes the database to schema 4. An older Companion version cannot open it; to go back, restore a backup made before the update.
- **Health** in the Control Center checks the sensors, the recorder, the database and the notification devices.
- A damaged configuration row is reported and does not block the page; the next save replaces it.

## 11. For developers

The card and the panel use one WebSocket command, `deepal_companion/request`, with `op`, `vehicle_id`, `view_id` and `data`. `date_range` turns two calendar days into one inclusive window for every consumer. The full operation list is in `graphify-out/operation-links.json`; the backend rules are in `docs/ai/BACKEND.md`.

### Trip operations

All times are epoch seconds, distances kilometres, speeds km/h, fuel litres, battery percent. `null` means the car did not report it; it is never a zero.

| Operation | `data` | Answer |
| --- | --- | --- |
| `trips_list` | `start_time`, `end_time` (epoch seconds or ISO with a time zone; default the last 7 days; at most 366 days) | `available`, `has_fuel`, `start`, `end`, `rows` (trips, oldest first, no positions), `totals` `{trips, km}`, `day_totals` `{"YYYY-MM-DD": {trips, km}}` |
| `trips_get` | `id` | `trip`, `has_fuel`, `line`: `[[time, latitude, longitude], …]` or `null` |
| `trips_today` | — | `available`, `has_fuel`, `day`, `trips`, `km`, `running`, `last` (the latest trip of the last 90 days, or `null`) |
| `trips_positions_get` | — | `on`, `supported` (the car has its own position entity), `reports` (it gives a usable place now), `saved`, `retention_days`, `can_edit` |
| `trips_positions_set` | `on` (administrator) | the same |
| `trips_positions_delete` | — (administrator) | the same, with `deleted` |

A trip has `id`, `start`, `start_exact`, `end` and `end_exact` (`null` while `running`), `running`, `gap`, `km`, `duration` (seconds), `avg_speed_kmh`, `battery_start`, `battery_end`, `battery_used` (negative when the level rose), `fuel_used`, `kwh_per_100km`, `l_per_100km`, `has_line` and `line_from` (whose positions the line holds: `car`, `phone` or `both`; `null` without a line, and for a line with positions saved before this was kept). With `start_exact` or `end_exact` false the time is the first or last reading that shows the trip, and `duration` is `null`. The rules and limits are at the top of `trips.py`.

### Departure operations

One departure per vehicle, kept in the database under `departure_state` (with its own `version`). Times are epoch seconds, plan times `HH:MM` in the Home Assistant time zone. Texts are codes, never sentences. The rules are at the top of `departure.py`.

| Operation | `data` | Answer |
| --- | --- | --- |
| `departure_preview` | `time` `"HH:MM"`, `charge` `{on, target?}` (50 to 100), `cabin` `{on, temperature?}`, `seat` `{on, level?}` (1 to 3). Defaults: charge and cabin on, seat off | the view below. Sends and saves nothing |
| `departure_get` | none | the state below |
| `departure_prepare` | as the preview, with `revision` and optionally the preview's `departure` | `accepted`, `reason`, `view`, and the state |
| `departure_cancel` | `revision` | `accepted`, `reason`, and the state |
| `departure_restore` | `revision`, `keep?` (true: leave the car's plan and forget the normal one) | `accepted`, `reason`, and the state |

**Permission** is that of the commands behind them, not the administrator role: control of the plan's switch, start and end entities (as `plan_set`), of the climate entity (as `precondition_start`), and of the seat entity. Reading needs read access to the vehicle. Missing permission is the error `unauthorized`, malformed data `invalid_format`; everything else is `accepted: false` with a `reason`.

**View:** `now`, `revision`, `departure`, `time`, `date`, `ok`, `reason`, `warnings`, and
- `charge`: `on`, `available`, `reason`, `level`, `level_fresh`, `plugged`, `charging`, `target`, `target_asked`, `stop_by` (`limit`, `car`, `full`, `end_time`, `departure`, `null`), `estimate` `{basis, minutes, margin_minutes, charges, power_kw}` with `basis` `history`, `power`, `default` or `none` (`minutes` includes the margin), `start`, `start_reason` (`usual`, `now`, `window`), `ready`, `short`, `level_at_departure`, `action` (`none`, `usual`, `temporary`), `why` (`already_there`, `no_plan_needed`, `usual_plan_fits`, `null`), `plan`, `usual_plan` (`{enabled, start, end, until_full}`) and `restore_at`.
- `cabin`: `on`, `available`, `reason`, `start`, `end`, `minutes`, `temperature`. `seat`: `on`, `available`, `reason`, `level`, `max_level`.

**State:** `revision`, `id`, `status`, `active`, `created`, `departure`, `time`, `ended`, `told`, `now`, `busy`, `problem`, and
- `charge`: `on`, `plan_status` (`none`, `usual`, `planned`, `sending`, `sent`, `confirmed`, `failed`, `yours`), `progress` (`off`, `waiting`, `charging`, `charged`, `yours`), `reason` (`unconfirmed`, `send_failed`, `interrupted`, `changed_by_person`), `action`, `plan`, `target`, `stop_by`, `start`, `ready`, `short`, `level`, `level_at_departure`, `basis`, `sent_at`, `confirmed_at`, `reached_at`.
- `cabin`: `on`, `status` (`off`, `planned`, `starting`, `on`, `skipped`, `stopped`, `failed`, `missed`, `cancelled`), `reason`, `temperature`, `start`, `seat`.
- `restore`: `status` (`none`, `armed`, `pending`, `sending`, `sent`, `done`, `skipped`, `failed`), `reason` (`changed_by_person`, `kept`, `gave_up`, `differs`, `unreadable`), `plan` (the normal plan), `due`, `attempts`, `can_restore`.
- `live`: `level`, `level_fresh`, `plugged`, `charging`, `plan`, `holds` (`temporary`, `usual`, `other`, `null`).

`status` goes `none`, `prepared`, `plan_sent`, `plan_confirmed`, `charging`, `cabin`, `done`, or ends as `failed`, `cancelled` or `expired`. The restore has its own status, because it goes on after the departure has ended.

| Codes | Meaning |
| --- | --- |
| `too_soon`, `nothing_to_do`, `time_changed` | less than 5 minutes away; no part has anything to do; the time now means another day than the page showed |
| `stale`, `busy`, `store_newer` | the state changed since the page read it; a command is running; a newer Companion wrote the state |
| `not_active`, `nothing_to_restore`, `restore_first`, `plan_pending` | no departure to cancel; no remembered plan; a failed restore must be settled first; the car has not answered the last plan command |
| `no_plan`, `plan_entities`, `permission`, `plan_locked`, `plan_unavailable`, `plan_unclear`, `usual_not_restorable`, `clock_change` | why charging cannot be prepared: no plan, missing plan entities, no permission, plan set in the app or car, entities unavailable, plan not fully known, a plan Companion could not write back, a window inside the hour the clocks change |
| `no_climate`, `permission`, `no_seat_heating`, `needs_cabin` | why the cabin or the seat cannot be prepared |
| `already_on`, `already_active`, `start_in_progress`, `stop_in_progress`, `battery_low`, `stopped_by_person`, `permission`, `too_late`, `interrupted`, `start_failed`, `not_confirmed` | why the cabin part was left alone or failed |

Warnings, none of which stops Prepare: `not_plugged`, `plug_unknown`, `level_unknown`, `level_old`, `short`, `target_limited`, `stops_by_time`, `target_not_kept`, `clock_change`, `time_moved`, `battery_low`.

### Valet operations

One Valet session per vehicle, kept per vehicle in its own Home Assistant Store (`deepal_companion_valet_<vehicle>`, version 1). The state is shared by every user and device of the car and is separate from the notification rules: `valet_settings` never changes `notifications_set`, and Alert Center saves, restores or presets never change the Valet settings. Times are epoch seconds; distances are shown in the car's own unit (`km` or `mi`), battery values are percent. No Valet operation sends a command to the car. The rules are at the top of `valet.py`.

| Operation | `data` | Answer | Who |
| --- | --- | --- | --- |
| `valet_get` | none | the view below | everyone who may see the vehicle |
| `valet_start` | none | `accepted`, `reason`, and the view | everyone who may see the vehicle |
| `valet_end` | `id` of the active session | `accepted`, `reason`, `summary`, and the view | everyone who may see the vehicle |
| `valet_report` | `id` of a finished session | the summary (`summary`) | everyone who may see the vehicle |
| `valet_settings` | any of `unlock`, `openings`, `distance`, `battery` (booleans) and `distance_km` (1, 2, 3, 5 or 10) | `accepted`, `reason`, and the view | administrator only |

**View:** `revision`, `settings` (`unlock`, `openings`, `distance`, `distance_km`, `battery`), `now`, `notify` (`enabled`, `phones`), `active` and `last` (null when absent). `active` has `id`, `start`, `phase` (`waiting` or `guarding`), `parked_at`, `duration`, `distance`, `unit`, `distance_partial`, `battery`, `battery_start`, `notifications`, `incidents`, `last_event`, `last_signal`, `locked`, `unlocked`. `last` is the newest stored record.

**Summary** (answer of `valet_end` and `valet_report`): `id`, `start`, `end`, `parked_at`, `odometer_start`, `odometer_end`, `distance`, `unit`, `distance_partial`, `battery_start`, `battery_end`, `openings`, `notifications`, `incidents`, `duration` and `timeline` (oldest first: `handover`, `parked` where guarding began, security events such as `unlocked`, `locked`, `unlocked_open` with `roles`, and `received`). A missing value is `null`, never zero. Openings count door, window, trunk and bonnet openings after joining a window with its door; notifications count messages actually sent (a silent update and a retry do not count again; the reminder counts). The timeline rows are read from the car log at view time and are never stored in the Valet file.

**Car log:** `car_log_get` (and therefore `car_log.view()`) answers a separate `valet` list: the finished and active sessions that overlap the asked period, each with `start`, `end` (`null` while active), `active`, `duration`, `distance`, `unit`, `distance_partial`, `battery_start`, `battery_end`, `openings`, `notifications` and `timeline`. Sessions are not written into `rows`, so the other lanes, counts and filters are unchanged. The page cuts a session at midnight on the board and shows its real start and end on its card.

Reasons for `accepted: false`: `already_active`, `not_active`, `wrong_session`. Validation errors are `invalid_format` (for example an unknown setting or a distance limit outside 1, 2, 3, 5 and 10).
