<p align="center"><img src="docs/images/header.webp" alt="Deepal Companion 2.3.0: unified vehicle control for Deepal S05, a Home Assistant integration" width="100%"></p>



# Deepal Companion

Your Deepal S05 in Home Assistant: vehicle controls, a customisable dashboard, charging sessions, energy history, costs, maintenance and phone alerts.

**Vehicles:** the Deepal S05, both the electric (EV) and the plug-in hybrid (PHEV). Fuel features appear only on a plug-in hybrid.

**How it fits together:** [**Deepal Alternative**](https://github.com/Sunek0/ha-deepal-alternative) connects Home Assistant to the car's cloud and provides its sensors and controls. Deepal Companion does not connect to the car itself: it adds the vehicle card, the Control Center, charging and cost history, preconditioning schedules, maintenance and notifications on top of those entities.

Deepal Companion works with [**Deepal Alternative**](https://github.com/Sunek0/ha-deepal-alternative) (`deepal`) for electric and plug-in hybrid vehicles. Install it as an **integration through Home Assistant Marketplace** (HACS on earlier Home Assistant versions). The Companion dashboard and Lovelace card are included in the same package.

[![Open your Home Assistant instance and add this repository to HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=rmxs&repository=deepal-S05-Companion&category=integration)


[Installation](docs/INSTALLATION.md) · [User manual](docs/USAGE.md) · [All settings](docs/SETTINGS.md) · [Preconditioning](docs/PRECONDITIONING.md) · [Notifications and Live notifications](docs/NOTIFICATIONS.md) · [Changelog](CHANGELOG.md)

## What’s new in 2.3.0

> [!IMPORTANT]
> **Coming from 2.0.0 or a 2.0.1 beta?** Make a backup first. Since 2.1.0 your saved data uses a database format that 2.0.0 cannot open, so going back needs a backup made before the update. Use [Deepal Alternative v1.9.0](https://github.com/Sunek0/ha-deepal-alternative/releases/tag/v1.9.0) or newer. Updating from 2.1.4 or 2.1.5 needs no special steps. Coming from 2.1.3 or earlier, the Companion database is upgraded too (since 2.1.4): make a backup first if you may want to go back.

- **Valet Guard:** hand the car to a valet and keep an eye on it from the card. The **Valet** button opens a window that shows whether the car is parked and locked, how long it has been handed over, the last event and the last signal from the car. Press **I handed the car over** and later **I got the car back** for a summary of the trip, the battery, the openings and every change with its time. While Valet is active, a small sign with a key stands beside the car in the picture. The **Valet** line is a section under Layout → Sections: you can move it and switch it off.
- **Valet alerts:** under Alert Center → Security & openings, choose if you want a message when the car unlocks, when something opens, when it moves more than 1, 2, 3, 5 or 10 km, or when the battery drops by 5% (not while charging). Messages go to the phones chosen in the Alert Center and only while Valet is active.
- **Valet in the car log:** a Valet row in the daily board shows each session from start to end. Tap it for the real start and end, the trip, battery, openings and notifications, and every change with its time.
- **Back returns you to your place:** going back from an inner page (an alert, a service record, a schedule, the icon picker) returns the window to where you were, instead of the top.
- **The picture fills the hero on the phone page:** under the car the photo goes on to the bottom of the hero, also with Roomy space around the car. The car, the costume and the light ring stay where they were, and everything a costume puts on the roof is shown whole.

### New in 2.2.0

- **Costumes for the car:** Christmas, New Year, Carnival, Easter bunny, Summer, Halloween, Ghost and Tron, from the side and from above. They follow the calendar by themselves, or you choose one, or none. [See them move](#costumes-for-every-season).
- **A new climate window:** one point sets the temperature and the minutes, and one start sends both. The air looks like real air, and the round climate button shows the way to the temperature you chose.
- **Trips show their consumption,** one by one with the arrows, and say whether the line came from the car or your phone.
- **Position from your phone** for a car that gives none, only while you are in the car.
- **A window for Power:** when the car was on, for each of the last seven days.
- **Settings are easier to find and safer to change:** the search opens the exact setting, custom dates are chosen in one calendar, and a value that cannot be saved is explained.
- **A calmer card:** it keeps its place when new readings arrive, and only the numbers change while the car charges.
- **A new [user manual](docs/USAGE.md),** task by task.

### New in 2.1.5

- **Miles everywhere, by itself:** when the odometer of your car counts miles in Home Assistant, every distance, speed, consumption and cost follows, in every window and in the notifications. Service then follows the official schedule of the United Kingdom. A car that counts kilometres stays exactly as it was.
- **Costs tab:** it keeps its place while the car charges, and what you open comes into view.
- **What the charger gave, and what the battery kept:** each day shows both for its charges, and a charging profile can suggest the efficiency your own receipts show.
- **Total paid** no longer takes a charge away from its station.
- **Charging curve:** a clean line without dots; tap or drag to read a moment.

### New since 2.1.4

- **Departure:** say once when you leave, and the car is charged and the cabin ready at that time. Your normal charge plan returns afterwards.
- **Map & Trips:** where the car is, and the trips of each day with distance, time, battery and petrol. Optional, and it also works for cars without a position.
- **Always one active charge plan (S05):** after you save a plan from Home Assistant and the car confirms it, Companion deletes older plans that are still on, so the car does not charge at both times. Plans that are off stay. Not tried on a real car yet.
- **One look for every window:** the windows of the card and the Control Center share the same rings, lists and buttons, in light and dark themes.
- **Renamed sensors keep their history,** and the cost per km also uses Home Assistant's own long-term statistics.
- **New Car View scenes:** morning, afternoon, evening and night pictures with a light circle under the car, in your theme colour when locked and orange when unlocked.
- **A new top view:** the car stands in a parking bay, or on a day or night road while it is on, with a wall charger and cable while it is plugged in.
- **A clearer information strip:** larger values, smaller units and smoother sideways navigation.
- **Move through zoomed charts** with one finger, or by dragging with the mouse.
- **Better daily petrol estimates** on plug-in hybrids, corrected when a new fuel reading arrives.
- **Clearer charging session editor:** the same words everywhere, and clear messages after saving.
- **Live notifications on iPhone** no longer stay on the phone after they ended, when the phone reported them late.
- **New icon** in Home Assistant, and the **Modern Cockpit** design is removed. A card that used it shows the usual layout of its profile.
- **Fixes:** fuel warnings appear only for the days they concern, petrol used after refuelling is counted on its day, and the charging curve shows the whole new charge again after a zoom.

After updating, restart Home Assistant and refresh the dashboard (Ctrl+F5). Your settings and history are kept. See the [changelog](CHANGELOG.md) for every change and [Installation and updates](docs/INSTALLATION.md).

## Gallery

### Your car

<p align="center"><img src="docs/images/feature-vehicle-card.webp" alt="Vehicle card: range, security, climate and energy" width="100%"></p>

<p align="center"><img src="docs/images/feature-mobile-experience.webp" alt="The card and preconditioning on a phone" width="100%"></p>

<p align="center"><img src="docs/images/feature-control-center.webp" alt="Control Center: Overview and Settings" width="100%"></p>

<table>
<tr><td width="50%"><img src="docs/images/feature-safe-commands.webp" alt="Confirmation before a command"></td><td width="50%"><img src="docs/images/feature-tyres-warnings.webp" alt="Tyre pressure and vehicle warnings"></td></tr>
<tr><td width="50%"><img src="docs/images/feature-statistics.webp" alt="Statistics and range windows"></td><td width="50%"><img src="docs/images/feature-card-energy.webp" alt="Energy window on the card"></td></tr>
<tr><td width="50%"><img src="docs/images/feature-top-view.webp" alt="The car from above"></td><td width="50%"><img src="docs/images/feature-trips.webp" alt="Trips of the week"></td></tr>
</table>

### Costumes for every season

The car dresses by itself for the time of year, from the side and from above. Choose one, or **Automatic**, under **Card & appearance → Appearance → Costume (Car View)**.

<table>
<tr><td width="50%"><a href="docs/videos/costume-christmas.mp4"><img src="docs/images/costume-christmas.webp" alt="Christmas costume on the car" width="100%"></a><br><b>Christmas</b><br>Video: <a href="docs/videos/costume-christmas.mp4">from the side</a> · <a href="docs/videos/costume-christmas-top.mp4">from above</a></td><td width="50%"><a href="docs/videos/costume-new-year.mp4"><img src="docs/images/costume-new-year.webp" alt="New Year costume on the car" width="100%"></a><br><b>New Year</b><br>Video: <a href="docs/videos/costume-new-year.mp4">from the side</a> · <a href="docs/videos/costume-new-year-top.mp4">from above</a></td></tr>
<tr><td width="50%"><a href="docs/videos/costume-carnival.mp4"><img src="docs/images/costume-carnival.webp" alt="Carnival costume on the car" width="100%"></a><br><b>Carnival</b><br>Video: <a href="docs/videos/costume-carnival.mp4">from the side</a> · <a href="docs/videos/costume-carnival-top.mp4">from above</a></td><td width="50%"><a href="docs/videos/costume-easter-bunny.mp4"><img src="docs/images/costume-easter-bunny.webp" alt="Easter bunny costume on the car" width="100%"></a><br><b>Easter bunny</b><br>Video: <a href="docs/videos/costume-easter-bunny.mp4">from the side</a> · <a href="docs/videos/costume-easter-bunny-top.mp4">from above</a></td></tr>
<tr><td width="50%"><a href="docs/videos/costume-summer.mp4"><img src="docs/images/costume-summer.webp" alt="Summer costume on the car" width="100%"></a><br><b>Summer</b><br>Video: <a href="docs/videos/costume-summer.mp4">from the side</a> · <a href="docs/videos/costume-summer-top.mp4">from above</a></td><td width="50%"><a href="docs/videos/costume-halloween.mp4"><img src="docs/images/costume-halloween.webp" alt="Halloween costume on the car" width="100%"></a><br><b>Halloween</b><br>Video: <a href="docs/videos/costume-halloween.mp4">from the side</a> · <a href="docs/videos/costume-halloween-top.mp4">from above</a></td></tr>
<tr><td width="50%"><a href="docs/videos/costume-ghost.mp4"><img src="docs/images/costume-ghost.webp" alt="Ghost costume on the car" width="100%"></a><br><b>Ghost: the sheet lifts when something opens</b><br>Video: <a href="docs/videos/costume-ghost.mp4">from the side</a> · <a href="docs/videos/costume-ghost-top.mp4">from above</a></td><td width="50%"><a href="docs/videos/costume-tron.mp4"><img src="docs/images/costume-tron.webp" alt="Tron costume on the car" width="100%"></a><br><b>Tron</b><br>Video: <a href="docs/videos/costume-tron.mp4">from the side</a> · <a href="docs/videos/costume-tron-top.mp4">from above</a></td></tr>
</table>

### Energy, charging and costs

<p align="center"><img src="docs/images/feature-liquid-gauge.webp" alt="Liquid energy gauge while charging" width="100%"></p>

<p align="center"><img src="docs/images/feature-liquid-gauge-animated.webp" alt="Animation of the liquid energy gauge while the car charges" width="390"></p>

<p align="center"><img src="docs/images/feature-energy-analytics.webp" alt="Electricity and fuel expenses" width="100%"></p>

<p align="center"><img src="docs/images/feature-charging-sessions.webp" alt="Charging sessions workspace" width="100%"></p>

<p align="center"><img src="docs/images/feature-battery-history.webp" alt="Battery and petrol history" width="100%"></p>

<p align="center"><img src="docs/images/feature-charge-target.webp" alt="Charge target" width="100%"></p>

<p align="center"><img src="docs/images/feature-charge-plan.webp" alt="Charge plan" width="100%"></p>

<table>
<tr><td width="50%"><img src="docs/images/feature-live-charging.webp" alt="Live charging on the card"></td><td width="50%"><img src="docs/images/feature-charging-profiles.webp" alt="Charging profiles and tariffs"></td></tr>
<tr><td width="50%"><img src="docs/images/feature-charger-limit.webp" alt="Charger setup"></td><td width="50%"><img src="docs/images/feature-refuelling.webp" alt="Fuel and refuelling"></td></tr>
<tr><td width="50%"><img src="docs/images/feature-charging-curve.webp" alt="Saved charging curve"></td><td width="50%"><img src="docs/images/feature-cost-reminder.webp" alt="Charging cost prompt on the card"></td></tr>
</table>

### Climate and comfort

<p align="center"><img src="docs/images/feature-departure.webp" alt="Departure: charged and ready when you leave" width="100%"></p>

<p align="center"><img src="docs/images/feature-preconditioning.webp" alt="Preconditioning and schedules" width="100%"></p>

<p align="center"><img src="docs/images/feature-comfort-controls.webp" alt="Cabin temperature and comfort defaults" width="100%"></p>

<table>
<tr><td width="50%"><img src="docs/images/feature-battery-protection.webp" alt="Battery protection for preconditioning"></td><td width="50%"><img src="docs/images/feature-seats.webp" alt="Seat heating, ventilation and steering wheel"></td></tr>
</table>

### Alerts, service and health

<p align="center"><img src="docs/images/feature-alert-center.webp" alt="Alert Center" width="100%"></p>

<p align="center"><img src="docs/images/feature-quiet-hours.webp" alt="Quiet hours" width="100%"></p>

<p align="center"><img src="docs/images/feature-valet.webp" alt="Valet Guard: the sign beside the car and the Valet line on the card" width="100%"></p>

<p align="center"><img src="docs/images/feature-vehicle-activity.webp" alt="Vehicle activity timeline" width="100%"></p>

<p align="center"><img src="docs/images/feature-maintenance.webp" alt="Maintenance: next service, history and timeline" width="100%"></p>

<p align="center"><img src="docs/images/feature-health.webp" alt="Health and diagnostics" width="100%"></p>

<table>
<tr><td width="50%"><img src="docs/images/feature-live-notifications.webp" alt="Live notification settings"></td></tr>
</table>

### Make it yours

<p align="center"><img src="docs/images/feature-appearance-studio.webp" alt="Card and appearance studio" width="100%"></p>

<table>
<tr><td width="50%"><img src="docs/images/feature-car-colours.webp" alt="Car paint colours"></td><td width="50%"><img src="docs/images/feature-car-skies.webp" alt="Scenes from morning to night and the neon city"></td></tr>
<tr><td width="50%"><img src="docs/images/feature-themes.webp" alt="Light theme and accent colour"></td><td width="50%"><img src="docs/images/feature-button-layouts.webp" alt="Button layouts"></td></tr>
<tr><td width="50%"><img src="docs/images/feature-custom-tiles.webp" alt="Your own sensors and buttons"></td><td width="50%"><img src="docs/images/feature-data-management.webp" alt="Export, backup and restore"></td></tr>
</table>

## How it started

Deepal Companion started as a personal project: a Home Assistant card I made for my own Deepal S05. I wanted a place to see the car’s status, use its controls and make the dashboard feel like something designed for the car.

As I used it, the project grew. A card became a companion for everyday things: checking the battery, looking back at charging sessions, keeping track of charging costs and getting an alert when the car needed attention. I decided to share it so other Deepal owners could use it and make it their own.

This release is the next step in that journey. More features and improvements will come as the project develops. Ideas, feedback and real-world experiences from other owners are welcome through [GitHub Issues](https://github.com/rmxs/deepal-S05-Companion/issues).

Made for my car, shared for yours.


[![Open your Home Assistant instance and add this repository to HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=rmxs&repository=deepal-S05-Companion&category=integration)


## The card and the Control Center

Deepal Companion has two surfaces, and they share your settings:

- **The Vehicle Card** is the dashboard card you add to a Home Assistant view (and the full-screen **Deepal Card** page). It shows the car, the controls, the energy tile and your information tiles, and it is the only place that sends commands to the car.
- **The Control Center** is the page in the Home Assistant sidebar. It has **Overview**, **Settings** and **Health**, holds the editors for charging profiles, alerts, preconditioning, maintenance and appearance, and it can open larger workspaces such as the Energy window and Charging Sessions.

A change in either place is saved once and seen in the other, per Home Assistant user and per card profile.

## Features

### Your vehicle

- Lock, windows, tailgate, climate, lights, horn and locate controls, where supported by your vehicle entities.
- Battery level and electric range, plus fuel level and fuel range on plug-in hybrids, with odometer, temperatures and humidity. Electric cars show no fuel items anywhere.
- Climate temperature controls, seat heating and ventilation, and steering-wheel heating where available.
- Tyre pressures in bar, kPa or psi, with vehicle warnings and adjustable pressure limits.
- Vehicle diagnostics, every warning the car reports and custom sensor tiles.
- **Range window:** tap the range number for your real range on a full battery, kilometres per 1 % of battery and energy per 100 km, with a 7 day, 30 day or 12 month chart.
- Statistics window for number tiles: chart for 7 days, 30 days or 12 months, with distance, fuel used, last refuel and temperature range.
- **Charge plan:** set the charging schedule (start, end or **Until full**) from the Energy tile or a Charge plan tile, with a check in **Health**. One plan is active at a time.
- **Departure:** one time for your next trip; Companion plans the charge, the cabin and the driver seat for it, then your usual plan returns.
- **Trips:** every trip with its time, distance, battery and petrol, by day and week, with or without a position.
- **Car logs:** one day at a glance: a row for each part of the car (unlocked, doors, windows, trunk, driving, charging, warnings), and a tap on a time says what happened there.
- Car View with five paint colours, three wheel choices, 3/4 or top views, a **Car side** setting that mirrors the 3/4 picture, and a background that stays plain black, shows one fixed scene, or follows the time of day (morning, afternoon, evening and night, or the neon city).
- Vehicle images that reflect doors, windows, bonnet, tailgate, lights and charging state.
- **Map & Trips, the map:** the car on Home Assistant's own map, either expandable, as a popup button, inside the vehicle image, or behind the summary of the day. It needs a location source that supplies coordinates (the Deepal Alternative `device_tracker`, or another `device_tracker` you point it at), and Home Assistant zones for Home, Work and your own places. No address lookup and no outside service. See [Map & Trips](docs/VEHICLE_LOCATION.md) for the limits.

> **Note: a workaround until the car gives its own GPS position.** Until the car's GPS is activated, your phone can give the position while you are in the car: in **Settings, Map & Trips**, leave **Vehicle location** on **Automatic** and choose your phone under it (CarPlay or Android Auto). The marker stays where you park. When the car starts giving its own position, that is used instead. See [Position from the phone](docs/VEHICLE_LOCATION.md#position-from-the-phone).


### Make the card your own

- Mobile, Tablet and Energy designs with adjustable width.
- Independent card profiles with editable names, duplication and profile management.
- Show, hide and reorder card sections, control buttons, top-right buttons and information tiles.
- Reorder user-added information tiles and diagnostic entities; choose tap actions with optional targets or navigation paths. Long press always opens entity info.
- Ten additional matching SVG icons: power on/off, wallbox, solar, garage, trip, location, timer, Wi-Fi and shield.
- Choose button layouts, sizes, labels and action confirmations.
- Select Photos or Car View, backgrounds, image zoom, spacing, aspect ratio and custom photos.
- A theme colour (nine choices) that follows through the card, Energy sheet, Notifications, Costs and Preconditioning.
- A waiting effect for commands (Spinning arc, Soft pulse or Neon ring) and a data update rate of Live, 5 min or 10 min.
- Custom airflow colours, battery/fuel colours and percentage thresholds.
- Interactive preview with live data and simulated vehicle states, including a charging-detected reminder demo.
- Settings updates shared between Companion and cards using the same profile.
- Add to dashboard button and visual Home Assistant card editor.
- English interface with Greek, Spanish, German and Italian translations on supported screens.

### Charging, energy and costs

- **Charge target** (the level you want), **Charger limit** (Companion stops your own charger at that target) and **Charge plan** (when the car may charge). They are three different controls and each has its own window.
- Automatic charging-session recording while dashboards are closed.
- A permanent charging archive containing sessions, saved prices and available charging curves.
- **Today** at a glance: battery, range in days of your usual driving, charges that need a price, this month's cost and the last 7 days.
- History by week, month or your own dates, with fuel history on plug-in hybrids.
- Refuelling detection on plug-in hybrids: detected from the fuel-volume sensor and confirmed on the card with litres and the amount paid, plus a fuel history and average price per litre. Estimates only; no car requests are sent.
- Daily distance, charged energy, estimated battery use and petrol use in litres from recorded fuel-volume decreases. Before the fuel volume sensor had readings, litres are worked out from the fuel level (%) times the tank size (the Fuel tank capacity setting, 51 L when not set).
- Smooth charging-current curves, touch/keyboard inspection, Low/High current and battery percentages when recorded.
- Optional on-card charging curve while charging.
- Charging scene in Car View: the car plugged into a wall charger, with a glowing cable and travelling light, a pulsing charger light and a light sweep, all in the theme colour. Charging details sit at the charger.
- Charging locations with individual tariffs, free charging and optional charger entities.
- Searchable charging-network name suggestions, custom names and profile deletion that preserves saved charges.
- Drag charging profiles by their grip to reorder them, or focus the grip and press Up/Down. The order saves automatically and is used in session profile dropdowns.
- Energy calculation from battery estimates, total energy meters, session energy meters or charger power. W/kW power is integrated over elapsed time; Wh/kWh energy meters are differenced.
- Charging efficiency accepts 1–100% (default 90%) and applies only to battery-based estimates: estimated charger energy = battery energy ÷ (efficiency / 100). Measured charger energy and entered receipt energy bypass this adjustment.
- An entered total paid takes precedence over the tariff calculation, including zero. Saved session prices remain independent of later profile edits.
- Displayed times, notification activity, health checks, session dates and Energy/charging charts always use Home Assistant’s configured server time zone, independently of the browser or user-profile time-zone choice. Language, date order and 12/24-hour display still follow the user profile. Daily chart grouping and period boundaries account for daylight-saving changes.
- Monthly energy delivery charts show spaced date labels; daily values remain available by hovering or focusing each bar.
- Per-session location, price per kWh, measured energy and total-payment editing.
- Cost totals in your Home Assistant currency for the selected period (energy, cost, paid price per kWh and free share) and a daily energy chart that separates free, paid and not-priced charging.
- Compact session cards with the real battery start and end level, charge duration and quick curve and edit buttons.
- Grid and table views, location and Not set filters, and date/cost sorting across the archive.
- Six sessions fetched per page, with up to three cards per row on wide screens.
- Charging-detected reminders with location assignment or dismissal until the next charge.
- Import of available Home Assistant Recorder sessions and charging readings.
- JSON export and database backup.

### Preconditioning

- Start and stop the cabin climate from the card (a **Preconditioning** button with a quick panel, or the climate pop-up). **Preconditioning** in the Control Center shows the status, schedules and diagnostics. The last choices are remembered.
- Schedules: once, daily, Mon–Fri or custom days, either **Start at** a time or **Ready by** a time. Scheduling is off by default.
- **Intelligent Climate** (optional, per schedule): the schedule runs only when the cabin is colder than your **Heat below** temperature or warmer than your **Cool above** temperature, and skips in between. It uses the cabin temperature, never the outside temperature, and a skipped schedule is not run later. [Details](docs/PRECONDITIONING.md#schedules)
- Every start and stop refreshes the car’s data first, asks the car for a fresh report right after the command and again while waiting, and refreshes once more afterwards. A command counts only when the car’s fresh report confirms it, with limited retries that are skipped when the car already reached the wanted state.
- Plain-language explanations when something fails, for example when the car is switched on or being driven, in which case the climate is handed over to the driver.
- Battery protection with your own minimum level (10–50 %): block a start, stop a running session, and choose whether it applies while charging.
- Phone notifications for results and problems, sharing the phone list with Live climate, with a Stop button and a test button.
- Climate diagnostics and recent runs, with every action in the notification activity and the Home Assistant log.
- The car limits remote climate to 15 minutes. Companion never extends it, and times shown are estimates.

#### How to: warm or cool the car before you leave

1. **Check the basics once.** Open **Deepal Companion → Settings → Quick access → Schedules**. It should show the vehicle and no error. Preconditioning needs the Deepal Alternative integration signed in, and the car online.
2. **Start by hand.** On the card, tap **Preconditioning**. Set the temperature and the duration (the car allows up to 15 minutes), then press **Start preconditioning**. The status goes from **Starting** to **Verifying** to **Active** once the car confirms the climate is on. Press **Stop preconditioning** to end it early.
3. **Set a schedule (optional).** In **Preconditioning**, choose **New schedule**. Choose **Once**, **Daily**, **Mon–Fri** or **Custom days**. Choose **Start at** a time, or **Ready by** a time (the climate then starts earlier by the preparation time). Pick the temperature and duration and save. Then turn on **Scheduled preconditioning**: schedules never run while it is off.
4. **Protect the battery.** Under **Settings → Automation protection**, choose your minimum level (10–50 %). A start is blocked at or below it, and a running session stops when the battery drops to it.
5. **Get notified.** In **Alert Center → Rules → Preconditioning messages**, turn on the switch, choose the phones and the events you want, and press **Send test notification**. “Sent to 1 of 1 phones” means Home Assistant accepted it.
6. **Check the result.** **Health** has the climate diagnostics: the last confirmed state, the last start and stop, any failure and the session history, which keeps 30 days. Administrators can empty it with **Clear history**.

If something does not work, see [Preconditioning troubleshooting](docs/TROUBLESHOOTING.md) and the full [Preconditioning guide](docs/PRECONDITIONING.md).

### Notifications

- Background alerts that work while the card and dashboard are closed.
- Seventeen alert types covering charging, security, openings, tyres, vehicle warnings, battery, fuel, climate, comfort functions and connection loss.
- Recipients selected from your Home Assistant Mobile App devices.
- Basic, Recommended and All presets.
- Quiet hours, alert delays, repeat intervals and maximum notification counts.
- Configurable thresholds and supported away-from-home or parked conditions, including cars left switched on, with optional Advanced conditions you build from sensors.
- “Why isn’t it sending?” explains each condition with current values and a **?** help for every line.
- A red unread counter on the card’s notifications button, saved per Home Assistant user.
- Information, Important and Critical severity.
- Editable titles, messages and icons, with vehicle-value tags and message previews.
- Alert text, buttons and Live notifications follow the Home Assistant language (English, Italian, Spanish, German, Greek).
- Supported action buttons, including Lock vehicle and Dismiss.
- Test notifications and recent activity with Load more, Delete and Delete all.
- Live charging, Live climate and Left open or unlocked as Live Activities on iPhone and Live Updates on supported Android devices, each in a Red, Orange, Yellow or Green you choose in Card & appearance → Advanced → Look.

## Live notifications on your phone

> [!IMPORTANT]
> **Keep the car on your Lock Screen.** Open **Deepal Companion → Settings → Alert Center**, select your receiving phone under **Delivery** and open one of the three **Live notifications**: **Live charging**, **Live climate** or **Left open or unlocked**. Turn on **Alert enabled**, adjust the options and use **Send test** to check your phone. iPhone Live Activities and Android Live Updates keep working while the dashboard is closed.
>
> Updates follow the car’s reported readings. These settings control notification updates; how often the car is read is configured in your vehicle integration (live connection when available, otherwise about every 5 minutes). **Data update rate** in Card & appearance → Advanced → App can slow saving and live updates to every 5 or 10 minutes.
>
> Live notifications require **Home Assistant 2026.7.0 or newer**, a compatible Companion App, and **iOS/iPadOS 17.2+** or **Android 16+**. [Full setup and test instructions](docs/NOTIFICATIONS.md#live-notifications-on-the-lock-screen).

## Requirements

- Home Assistant **2026.7.0 or newer**.
- [**Deepal Alternative**](https://github.com/Sunek0/ha-deepal-alternative) **v1.9.0 or newer** ([release](https://github.com/Sunek0/ha-deepal-alternative/releases/tag/v1.9.0)), configured with your vehicle and its entities enabled.
- **Marketplace** on Home Assistant 2026.11 or newer, or **HACS** on earlier supported versions.
- The **Home Assistant Companion App** for phone notifications.
- Administrator access for integration setup and notification configuration.

Available controls and readings depend on the entities supplied by your vehicle integration.

## Install through Marketplace

1. Open **Settings → Marketplace → Add from link**.
2. Enter `https://github.com/rmxs/deepal-S05-Companion`, choose **Add**, and connect GitHub if prompted.
3. Open **Deepal Companion** and select **Install**. Follow any restart prompt.
4. Open **Settings → Devices & services → Add integration → Deepal Companion**.
5. Select your vehicle and confirm its name, detected type, paint colour and wheels.
6. Open **Deepal Companion** in the sidebar, then **Settings → Card & appearance**.
7. Choose a profile, select **Add to dashboard**, and choose your dashboard and view.

On Home Assistant versions before 2026.11, use **HACS → ⋮ → Custom repositories**, add the same repository as an **Integration**, download it and restart Home Assistant before setup.

[Detailed installation, manual setup and updates](docs/INSTALLATION.md).

## Update from an earlier version

1. Update **Deepal Companion** in Marketplace or HACS.
2. **Restart Home Assistant.** Preconditioning runs in the backend.
3. Reload your dashboard page (Ctrl+F5, or in the Home Assistant app **Settings → Companion app → Debugging → Reset frontend cache**).

Your card profiles, settings, charging sessions and history are kept. Make a Home Assistant backup first, as with any update. There is no need to remove the integration or clear all browser data.

## Find your settings

The Control Center has **Overview**, **Settings** and **Health**. Everything below is under **Settings** (Health is in the Control Center bar).

**Card & appearance** has six tabs: **Layout**, **Appearance**, **Controls**, **Charging**, **Vehicle** and **Advanced**.

| Open | What you can configure |
| --- | --- |
| **Card & appearance → Card profile / Card design** | Profile name, Duplicate / New profile / Delete, design style (Mobile/Tablet/Energy), maximum width and the Deepal Alternative connection badge |
| **Card & appearance → Layout** | Section order and visibility, buttons, information tiles and items on the vehicle image |
| **Card & appearance → Appearance** | Theme colour (Style), the car image and Car View: image style, view, background, and on-screen messages |
| **Card & appearance → Controls** | Climate tile, confirm temperature change, and Button behaviour (waiting effect and action confirmations) |
| **Card & appearance → Charging** | Charging details and effect on the card, the Energy tile and charging text, the charge plan button and cost selector |
| **Card & appearance → Vehicle** | Entity prefix, vehicle type, battery capacity, car colour and wheels, and tyre pressure limits |
| **Card & appearance → Advanced** | Three categories: **Vehicle and sensors** (full-tank range, photos, climate on-mode, new sensors, entity mapping), **Look** (card name, image size and space, margins, airflow, level and notification colours) and **Charging records** (charging reminder, charge detection, charging curve) |
| **Alert Center** | Rules and custom alerts, devices, timing, messages, quiet hours, Live notifications, tests and activity |
| **Schedules** (Quick access), **Comfort defaults**, **Automation protection** | Preconditioning start/stop and schedules, default temperature, duration and seats, battery protection and retries |
| **Charging profiles & tariffs**, **Charger setup** | Locations, tariffs, free charging and charger sensors, and the Charger limit |
| **Maintenance setup**, **Data management** | Service intervals and reminders; export, backup and imports |
| **App** | Data update rate, Card page and Sidebar; they apply to every car and every card profile |

Charging history, costs and curves are on the Overview under **All sessions** and **Energy**.

For every available option, see the [settings reference](docs/SETTINGS.md). For practical tasks, follow the [user manual](docs/USAGE.md).

## Your charging archive

Sessions, saved cost assignments and captured charging readings are stored in Companion’s database. They remain available after Home Assistant Recorder purges its history.

Older sensor readings are compressed automatically without discarding their values. Saved history continues to grow as you use the car, so keep database backups and allow space for the archive.

Use **Settings → Data management** to import available Recorder charges, export JSON or write a database backup. Battery-based energy and fuel consumption figures are estimates. Charging curves depend on recorded current readings.

## Known limitations

- Fuel, refuelling and petrol history exist only on a plug-in hybrid.
- Controls and readings depend on the entities that Deepal Alternative provides, and on how recent the car's data is. The car often sleeps, so a reading can be 30 to 60 minutes old; Companion asks for fresh data before a command.
- The browser's own date and time pickers may follow the browser's or the operating system's format instead of Home Assistant's. The value you choose is saved correctly.
- Notification texts that Companion builds on the server use plain numbers, because Home Assistant has no number-format preference for each recipient there.
- Notifications depend on the car's data and on your phone; delivery cannot be guaranteed.

## Help

- [Installation and updates](docs/INSTALLATION.md)
- [User manual, task by task](docs/USAGE.md)
- [Complete settings reference](docs/SETTINGS.md)
- [Preconditioning](docs/PRECONDITIONING.md)
- [Map & Trips](docs/VEHICLE_LOCATION.md)
- [Phone alerts and Live notifications](docs/NOTIFICATIONS.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Backend manual: integration and vehicle settings](docs/BACKEND_MANUAL.md)
- [Development changelog](DEVELOPMENT_CHANGELOG.md) (technical history for maintainers)
- [Report an issue](https://github.com/rmxs/deepal-S05-Companion/issues)

## Support the project

If you enjoy using Deepal Companion, you can [support me on Ko-fi](https://ko-fi.com/leftk) for the time I spend on the project. Support is optional, and every feature is available to everyone.

<a href="https://ko-fi.com/leftk">Support me on Ko-fi</a>



## Credits and licence

Vehicle Car View images are adapted from [DEC Deepal](https://github.com/manuelem1984/dec_deepal), by Comunidad Deepal España (DEC) / manuelem1984. Thank you for sharing this work with the Deepal community.

Deepal Companion code is licensed under the [GNU General Public License v3.0](LICENSE). The DEC Deepal vehicle images and other third-party assets retain their original licences and notices; see [Third-party notices](THIRD_PARTY_NOTICES.md).

Unofficial project. Not affiliated with Deepal or Changan.

Made with ♥ in Greece · L.K.
