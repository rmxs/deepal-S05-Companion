<p align="center"><img src="docs/images/header.webp" alt="Deepal Companion 2.1.0: unified vehicle control for Deepal S05, a Home Assistant integration" width="100%"></p>



# Deepal Companion

Your Deepal S05 in Home Assistant: vehicle controls, a customisable dashboard, charging sessions, energy history, costs and phone alerts.

Deepal Companion works with [**Deepal Alternative**](https://github.com/Sunek0/ha-deepal-alternative) (`deepal`) for electric and plug-in hybrid vehicles. Install it as an **integration through Home Assistant Marketplace** (HACS on earlier Home Assistant versions). The Companion dashboard and Lovelace card are included in the same package.

[![Open your Home Assistant instance and add this repository to HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=rmxs&repository=deepal-S05-Companion&category=integration)


[Installation](docs/INSTALLATION.md) · [User guide](docs/USAGE.md) · [All settings](docs/SETTINGS.md) · [Preconditioning](docs/PRECONDITIONING.md) · [Notifications and Live notifications](docs/NOTIFICATIONS.md) · [Changelog](CHANGELOG.md)

## What’s new in 2.1.0

> [!IMPORTANT]
> **Before you update:** make a backup. This version moves your saved data to a new database format that 2.0.0 cannot open, so going back needs a backup made before the update. Use [Deepal Alternative v1.9.0](https://github.com/Sunek0/ha-deepal-alternative/releases/tag/v1.9.0) or newer.

- **Control Center:** the separate Companion pages are now one application with **Overview**, **Settings** and **Health**. Old links such as `#sessions` or `#notifications` open the matching screen.
- **Alert Center and Card & appearance:** rules, delivery and quiet hours in one place, and a card studio with a live preview.
- **Energy, fuel and costs:** Combined, Charging and Fuel views, a Charging Sessions workspace, Battery & petrol history, and refuelling detection for plug-in hybrids.
- **Maintenance:** a service schedule, service history, phone reminders and an optional **Next Service** tile.
- **Charger limit:** stops your own charger at the target you set (70, 80 or 90 %, or 50 to 99 %). Start with **Dry run**.
- **On the card:** a **Liquid** Energy tile style, a **Range window**, a **Black** car colour and a **Car side** setting.

After updating, restart Home Assistant and refresh the dashboard (Ctrl+F5). See the [changelog](CHANGELOG.md).

## Gallery

### Your car

<p align="center"><img src="docs/images/feature-vehicle-card.webp" alt="Vehicle card: range, security, climate and energy" width="100%"></p>

<p align="center"><img src="docs/images/feature-mobile-experience.webp" alt="Control Center on a phone" width="100%"></p>

<p align="center"><img src="docs/images/feature-control-center.webp" alt="Control Center overview on desktop" width="100%"></p>

<table>
<tr><td width="50%"><img src="docs/images/feature-safe-commands.webp" alt="Confirmation before a command"></td><td width="50%"><img src="docs/images/feature-tyres-warnings.webp" alt="Tyre pressure and vehicle warnings"></td></tr>
<tr><td width="50%"><img src="docs/images/feature-statistics.webp" alt="Statistics and range windows"></td><td width="50%"><img src="docs/images/feature-card-energy.webp" alt="Energy window on the card"></td></tr>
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

<p align="center"><img src="docs/images/feature-preconditioning.webp" alt="Preconditioning and schedules" width="100%"></p>

<p align="center"><img src="docs/images/feature-comfort-controls.webp" alt="Cabin temperature and comfort defaults" width="100%"></p>

<table>
<tr><td width="50%"><img src="docs/images/feature-battery-protection.webp" alt="Battery protection for preconditioning"></td></tr>
</table>

### Alerts, service and health

<p align="center"><img src="docs/images/feature-alert-center.webp" alt="Alert Center" width="100%"></p>

<p align="center"><img src="docs/images/feature-quiet-hours.webp" alt="Quiet hours" width="100%"></p>

<p align="center"><img src="docs/images/feature-maintenance.webp" alt="Maintenance schedule" width="100%"></p>

<p align="center"><img src="docs/images/feature-vehicle-activity.webp" alt="Vehicle activity timeline" width="100%"></p>

<p align="center"><img src="docs/images/feature-health.webp" alt="Health and diagnostics" width="100%"></p>

<table>
<tr><td width="50%"><img src="docs/images/feature-live-notifications.webp" alt="Live notification settings"></td></tr>
</table>

### Make it yours

<p align="center"><img src="docs/images/feature-appearance-studio.webp" alt="Card and appearance studio" width="100%"></p>

<table>
<tr><td width="50%"><img src="docs/images/feature-car-colours.webp" alt="Car paint colours"></td><td width="50%"><img src="docs/images/feature-car-skies.webp" alt="Sky and neon city backgrounds"></td></tr>
<tr><td width="50%"><img src="docs/images/feature-themes.webp" alt="Light theme and accent colour"></td></tr>
<tr><td width="50%"><img src="docs/images/feature-button-layouts.webp" alt="Button layouts"></td><td width="50%"><img src="docs/images/feature-seats.webp" alt="Seat heating, ventilation and steering wheel"></td></tr>
<tr><td width="50%"><img src="docs/images/feature-custom-tiles.webp" alt="Your own sensors and buttons"></td><td width="50%"><img src="docs/images/feature-data-management.webp" alt="Export, backup and restore"></td></tr>
</table>

## How it started

Deepal Companion started as a personal project: a Home Assistant card I made for my own Deepal S05. I wanted a place to see the car’s status, use its controls and make the dashboard feel like something designed for the car.

As I used it, the project grew. A card became a companion for everyday things: checking the battery, looking back at charging sessions, keeping track of charging costs and getting an alert when the car needed attention. I decided to share it so other Deepal owners could use it and make it their own.

This release is the next step in that journey. More features and improvements will come as the project develops. Ideas, feedback and real-world experiences from other owners are welcome through [GitHub Issues](https://github.com/rmxs/deepal-S05-Companion/issues).

Made for my car, shared for yours.


[![Open your Home Assistant instance and add this repository to HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=rmxs&repository=deepal-S05-Companion&category=integration)


## Features

### Your vehicle

- Lock, windows, tailgate, climate, lights, horn and locate controls, where supported by your vehicle entities.
- Battery level and electric range, plus fuel level and fuel range on plug-in hybrids, with odometer, temperatures and humidity. Electric cars show no fuel items anywhere.
- Climate temperature controls, seat heating and ventilation, and steering-wheel heating where available.
- Tyre pressures in bar, kPa or psi, with vehicle warnings and adjustable pressure limits.
- Vehicle diagnostics, selectable warning indicators and custom sensor tiles.
- **Range window:** tap the range number for your real range on a full battery, kilometres per 1 % of battery and energy per 100 km, with a 7 day, 30 day or 12 month chart.
- Statistics window for number tiles: chart for 7 days, 30 days or 12 months, with distance, fuel used, last refuel and temperature range.
- **Charge plan:** set the charging schedule (start, end or **Until full**) from the Energy tile or a Charge plan tile, with a check in **Health**.
- **Car logs:** plain-language list of locks, doors, windows, charging, warnings and preconditioning, grouped by day, with filters.
- Car View with five paint colours, three wheel choices, 3/4 or top views, a **Car side** setting that mirrors the 3/4 picture, and a neon city background that follows the time of day.
- Vehicle images that reflect doors, windows, bonnet, tailgate, lights and charging state.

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

- Automatic charging-session recording while dashboards are closed.
- A permanent charging archive containing sessions, saved prices and available charging curves.
- Weekly (default) and monthly battery history, with fuel history on plug-in hybrids, and previous-period navigation.
- Refuelling detection on plug-in hybrids: detected from the fuel-volume sensor and confirmed on the card with litres and the amount paid, plus a fuel history and average price per litre. Estimates only; no car requests are sent.
- Daily distance, charged energy, estimated battery use and petrol use in litres from recorded fuel-volume decreases. Before the fuel volume sensor had readings, litres are worked out from the fuel level (%) times the tank size (the Fuel tank capacity setting, 51 L when not set).
- Smooth charging-current curves with changed-reading dots, touch/keyboard inspection, Low/High current and battery percentages when recorded.
- Optional on-card charging curve while charging.
- Charging details, cable flow, charge-port pulse and light-sweep effects.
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

- Start and stop the cabin climate from the card (a **Preconditioning** button with a quick panel, or the slim line in the climate pop-up). **Preconditioning** in the Control Center shows the status, schedules and diagnostics. The last choices are remembered.
- Schedules: once, daily, Mon–Fri or custom days, either **Start at** a time or **Ready by** a time. Scheduling is off by default.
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
- Fifteen alert types covering charging, security, openings, tyres, vehicle warnings, battery, fuel, climate, comfort functions and connection loss.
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

## Find your settings

The Control Center has **Overview**, **Settings** and **Health**. Everything below is under **Settings**.

**Card & appearance** has six tabs: **Layout**, **Appearance**, **Controls**, **Charging**, **Vehicle** and **Advanced**.

| Open | What you can configure |
| --- | --- |
| **Card & appearance → Card profile / Card design** | Profile name, Duplicate / New profile / Delete, design style (Mobile/Tablet/Energy), maximum width and the Deepal Alternative connection badge |
| **Card & appearance → Layout** | Section order and visibility, buttons, information tiles and items on the vehicle image |
| **Card & appearance → Appearance** | Theme colour (Style), the car image and Car View: image style, view, background, and on-screen messages |
| **Card & appearance → Controls** | Climate tile, temperature selector, confirm temperature change, and Button behaviour (waiting effect and action confirmations) |
| **Card & appearance → Charging** | Charging details and effect on the card, the Energy tile and charging text, the charge plan button and cost selector |
| **Card & appearance → Vehicle** | Entity prefix, vehicle type, battery capacity, car colour and wheels, diagnostic indicators and tyre pressure limits |
| **Card & appearance → Advanced** | Four categories: **App** (card name, card page, sidebar, data update rate), **Vehicle and sensors** (full-tank range, photos, climate on-mode, new sensors, entity mapping), **Look** (image size and space, margins, airflow, level and notification colours) and **Charging records** (charging reminder, charge detection, charging curve) |
| **Alert Center** | Rules and custom alerts, devices, timing, messages, quiet hours, Live notifications, tests and activity |
| **Schedules** (Quick access), **Comfort defaults**, **Automation protection** | Preconditioning start/stop and schedules, default temperature, duration and seats, battery protection and retries |
| **Charging profiles & tariffs**, **Charger setup** | Locations, tariffs, free charging and charger sensors, and the Charger limit |
| **Maintenance setup**, **Data management**, **Health** | Service intervals and reminders; export, backup and imports; checks and diagnostics |

Charging history, costs and curves are on the Overview under **All sessions** and **Energy**.

For every available option, see the [settings reference](docs/SETTINGS.md). For practical tasks, follow the [step-by-step user guide](docs/USAGE.md).

## Your charging archive

Sessions, saved cost assignments and captured charging readings are stored in Companion’s database. They remain available after Home Assistant Recorder purges its history.

Older sensor readings are compressed automatically without discarding their values. Saved history continues to grow as you use the car, so keep database backups and allow space for the archive.

Use **Settings → Data management** to import available Recorder charges, export JSON or write a database backup. Battery-based energy and fuel consumption figures are estimates. Charging curves depend on recorded current readings.

## Help

- [Installation and updates](docs/INSTALLATION.md)
- [Step-by-step user guide](docs/USAGE.md)
- [Complete settings reference](docs/SETTINGS.md)
- [Preconditioning](docs/PRECONDITIONING.md)
- [Phone alerts and Live notifications](docs/NOTIFICATIONS.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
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
