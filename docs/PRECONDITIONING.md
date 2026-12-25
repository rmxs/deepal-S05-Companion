# Preconditioning

[README](../README.md) · [User guide](USAGE.md) · [All settings](SETTINGS.md) · [Notifications](NOTIFICATIONS.md) · [Troubleshooting](TROUBLESHOOTING.md)

Preconditioning turns the car’s climate on remotely, so the cabin is comfortable when you get in. Start it by hand from the card, or let a schedule do it. Companion checks that the car really did what was asked, tells you the result and keeps a record of every step.

The car allows remote climate for **15 minutes at most**, and it switches itself off after that. Companion never tries to extend it. Remaining and end times are estimates, because the car does not report how long the climate has been running.

Remote climate works only when the car is **parked and switched off**.

## Screenshots

<p align="center"><img src="images/feature-preconditioning.webp" alt="Preconditioning on the card: temperature, duration, Start, schedules and notifications" width="100%"></p>

## Where to find it

- **Vehicle card:** open **Preconditioning** in the **More** panel (or in the main button row if you moved it there). A small panel opens with the temperature, the duration, Start and Stop. **More settings in the Companion dashboard** opens it in the Control Center.
- **Control Center → Preconditioning** (**Settings → Quick access → Schedules**, or the Preconditioning widget on the Overview): the Start/Stop panel with temperature, duration and comfort, the schedules and the recent runs. **Settings → Comfort defaults** sets the starting values, **Settings → Automation protection** holds battery protection and retry rules, and **Health** has the climate diagnostics.
- **Alert Center:** the preconditioning notification choices and the notification language.

The button on the card is coloured while Companion’s own preconditioning is running. A small pulsing dot shows that a schedule is set.

Everything is saved in one place. A choice you change on the card, in the Control Center or in the Alert Center is the same choice everywhere.

## Start and stop by hand

1. Open **Preconditioning** on the card.
2. Move the **Temperature** bar (18–32 °C, in 0.5 °C steps) and the **Duration** bar (1–15 minutes).
   In the card popup you can also use the temperature slider, the **Cool**, **Comfort** and **Warm** quick choices, and the **5**, **10** and **15** minute buttons. The refresh button asks the car for fresh data and keeps spinning until the new report arrives. The sliders icon at the top opens the Preconditioning page of the Companion dashboard, and tapping the notifications text opens it at the link to Notifications (administrators only).
3. Press **Start preconditioning**. While it runs, the button is replaced by a countdown with a **Stop** button.
4. Watch the status chip: **Starting**, **Verifying**, then **Active**. Press **Stop preconditioning** at any time to end it early.

The last temperature and duration you choose are remembered for next time and for new schedules. There is no separate “default” setting to maintain.

If the climate is already on, Companion changes nothing and says so. The climate pop-up on the card then shows **Running** instead of the choices, with **Stop** only when Companion started it. If someone starts the climate in the Deepal app or in the car, Companion does not stop it for you.

## What happens on every Start and Stop

1. Companion asks the car for fresh data and waits briefly for a newer report.
2. It checks the climate, the battery and the car’s availability.
3. It sends the command.
4. It waits for the car to **report** the change. A successful request alone is never treated as success. A few seconds after the command, and again while waiting, Companion asks the car for a fresh report, so confirmation does not depend on the car’s normal update interval.
5. It asks for fresh data once more afterwards.

If the car does not confirm, Companion tries again, up to the number of attempts you set. Before each retry it refreshes the car’s data and checks again, and if the car already reached the wanted state it confirms instead of sending the command a second time. The same checks run before each retry. If the result still cannot be confirmed, the status shows **Failed** or **Unknown** and you get a message.

## Schedules

Open **Preconditioning → Schedules → Create schedule**.

- **Repeat:** Once, Daily, Mon–Fri or Custom days.
- **Mode:**
  - **Start at** turns the climate on exactly at the time you choose.
  - **Intelligent Climate** (optional, off by default): precondition only when needed. Set the **Cabin target** (18–32 °C) and drag the two handles of the **Activation temperature** range: the orange handle is the **Heat below** temperature, the blue handle the **Cool above** temperature (5–40 °C). Orange means heating, green means no activation, blue means cooling. The car always receives the same temperature command and decides itself whether to heat or cool. The lower handle always stays below the upper one and the target stays between them; a handle stops at its limit and no other temperature is changed for you. A small marker shows the current cabin temperature when the reading is recent. The preview below the range says what the schedule would do if it ran now, for example **Heating needed 15°C → 24°C**, **Cooling needed 30°C → 24°C** or **No activation needed**; it never means that the climate is running. At the scheduled start Companion reads the cabin temperature (never the outside temperature): it starts below Heat below or above Cool above and skips otherwise (both limits count as comfortable). If the reading is older than 30 minutes (or missing), Companion asks the car for fresh data once with the normal **Refresh vehicle data**, waits up to 45 seconds and decides again; if there is still no recent reading the run is skipped. **How Companion knows the cabin temperature is current:** a value that changed within the last 30 minutes is current. Otherwise Companion asks the car for fresh data once and waits (at most 45 seconds) for a newer report from the car. The first newer report does not always contain the cabin temperature, so Companion then waits 15 seconds more for the rest of the report (in recorded data it always followed within 12 seconds); a value that changes earlier is used at once. After that the cabin temperature counts as measured even when it is unchanged (for example 12 °C before and 12 °C after), and stays current for 30 minutes. If the car does not answer in time, or the temperature is unknown, the run is skipped as **temperature not current**. A value restored after the integration reloads or Home Assistant restarts, or an older report from before the refresh, never counts as new by itself. Nothing is refreshed while you edit a schedule. A skip is not an error: it is shown in Recent runs, the schedule stays on, and the run is never retried or started later. Duration, comfort functions, Battery protection and manual Start are unchanged. Switching it off keeps your values. A small Sparkles icon after the schedule name (vehicle card, Overview, schedule list) shows an Intelligent schedule: green while it and the main schedule switch are on, grey when either is off. Schedules created earlier as **Heat only** or **Cool only** keep exactly that behaviour; the editor shows one handle and a **Switch to automatic** button, and nothing changes until you tap it.
  - **Ready by** starts earlier by the preparation time, so the cabin is ready at your time. The cabin may not reach the target by then.
- **Date** (for Once), **Start time** or **Ready time**, **Duration** or **Preparation time** (1–15 minutes) and **Temperature**.
- An optional **Name**.

Turn each schedule on or off with its switch. A schedule set to **Once** switches itself off after it runs. You can keep up to 20 schedules.

The main switch **Scheduled preconditioning** is **off by default**. While it is off, no schedule runs, and manual Start still works.

Times follow the Home Assistant time zone, including daylight-saving changes and schedules that cross midnight.

If Home Assistant was not running at the start time, Companion starts the schedule only if it is less than five minutes late. Otherwise it records the run as missed and tells you. After a restart, Companion never repeats an old Start.

A schedule is skipped, and recorded, when the climate is already on, another session is running, or battery protection blocks it.

### Intelligent Climate: an example

Suppose a schedule has **Cabin target 24 °C**, **Heat below 19 °C** and **Cool above 32 °C**.

| Cabin temperature at the scheduled start | What Companion does |
| --- | --- |
| Below 19 °C | Starts the climate, aiming for 24 °C |
| 19 °C to 32 °C, including 19 °C and 32 °C | Skips the schedule and sends nothing |
| Above 32 °C | Starts the climate, aiming for 24 °C |

The decision uses the temperature **inside the car**, never the outside temperature. The skip is recorded in the activity, with the reason.

**How Companion makes sure the reading is recent.**

1. If the cabin temperature changed within the last 30 minutes, Companion uses it.
2. Otherwise it asks the car for fresh data once (the normal **Refresh vehicle data**) and waits, for at most 45 seconds in total, for a newer report.
3. The first newer report does not always contain every value, so Companion waits another 15 seconds for the rest of it. After that it accepts the cabin temperature even if it is unchanged: a steady 12 °C counts as measured.
4. If no suitable reading arrives in time, the schedule is skipped as **temperature not current**. **A skipped schedule is never run later.**

The 15 seconds are an estimate based on recorded car reports. Home Assistant cannot see which values a report contains, so this is not a guarantee that the car has finished refreshing. Battery protection is checked the same way before a start.

## Battery protection

Open **Preconditioning → Battery protection**. It is off by default.

- **Minimum battery:** 10–50 % in 5 % steps. This is your own choice, not a manufacturer recommendation. It uses the traction battery level, not fuel or the 12 V battery.
- **Block START at or below the minimum:** Start is refused at or below the minimum, and also when the battery level is unavailable or still not current after the refresh.
- **Request STOP at the minimum:** a running session is stopped when the battery drops to the minimum. It can act later than the exact moment if reports are delayed.
- **Apply while charging:** on by default and recommended. Turn it off to let a plugged-in, charging car run below the minimum.

The car often sleeps deeply, so its last battery reading may be 30–60 minutes old. That is normal: before every Start, manual or scheduled, Companion asks the car for fresh data and checks the new reading. With **Block START at or below the minimum** on, the battery level is checked like the cabin temperature above: after that refresh and its settling time an unchanged level (for example 85 % before and after) is accepted, and a level at or below the minimum blocks the Start. If the car does not answer in time, the Start is blocked as **battery level not current**. The automatic stop during preconditioning is not affected and works as before.

_Limit:_ Home Assistant cannot see which fields a single car report contained. The 15-second settling time rests on the recorded reports, not on a signal from the Deepal integration; if the car ever sends the rest of a report later than that, an unchanged value could be read before it arrives.

## Notifications

Preconditioning notifications and the notification language are set only in the Alert Center. See [NOTIFICATIONS.md](NOTIFICATIONS.md#preconditioning-messages).

## If someone drives the car

If the car is switched on or driven, Deepal does not allow remote climate and answers with an error. Companion explains this in plain words, does **not** retry, and hands the climate over to the driver: it stops managing the session and sends no more commands. It also hands over when the odometer shows the car has moved.

## Advanced: retries and checks

Open **General → Advanced: retries and checks**.

| Setting | Range | Default | What it does |
| --- | --- | --- | --- |
| Attempts | 1–3 | 3 | How many times a Start or Stop is sent in total. The car is checked again before each retry. |
| Wait between attempts | 10–120 s | 30 s | Pause before trying again, to respect the Deepal limit. |
| Wait for the car to answer | 30–180 s | 90 s | If the car does not report the change within this time, the attempt counts as not confirmed. |

## Activity and diagnostics

Every action is written to the notification activity and to the Home Assistant log. The climate diagnostics in **Health** show the current operation, the last confirmed state, the last successful Start and Stop, the last failure, the number of retries, and the session history.

The session history keeps the last 30 days and removes older entries automatically. When it grows long it scrolls inside its own box. Administrators can empty it at any time with **Clear history** (after a confirmation); this does not touch Recent activity in Notifications. Stop entries give the reason in words, for example “Planned duration reached”, “Stopped by battery protection” or “Stopped by you”.

## Good to know

- Preconditioning needs the **Deepal Alternative** climate entity, its **Refresh vehicle data** button and its battery level sensor.
- Companion sends climate commands only when you press Start or Stop, when a schedule you created is due, or when battery protection stops a session you started.
- Restart Home Assistant after updating, because preconditioning runs in the backend.

## Confirmations

Deleting a schedule or clearing the session history asks for confirmation in a popup.
