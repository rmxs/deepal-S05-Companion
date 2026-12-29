# Troubleshooting

[README](../README.md) · [Installation](INSTALLATION.md) · [User manual](USAGE.md)

## Companion is missing from Add integration

1. Restart Home Assistant after installing it.
2. For a manual install, check `/config/custom_components/deepal_companion/manifest.json`.
3. Check **Settings → System → Logs** for a Deepal Companion error.

## No vehicle is found

1. Open **Settings → Devices & services → Deepal Alternative**.
2. Confirm the vehicle and its battery sensor are enabled.
3. Check that the battery sensor is a percentage sensor.
4. Try adding Deepal Companion again.

## The page appears unstyled or reports an unknown operation

1. Restart Home Assistant after the update.
2. Fully reload the browser or reopen the Companion App.
3. Reopen the page and choose **Try again**, if shown. If the page does not load, it shows an error with **Try again** after 45 seconds.

## Settings are missing after an update

After an update, an already open page can keep running the older Companion files until it is reloaded, and the old settings editor then lacks newer groups such as **Map & Trips**. Companion registers its files under an address that carries the version and revision, and on every start it updates its own dashboard resource to that address, so a normal reload loads the new files.

1. Reload the browser page (Ctrl+F5, or Cmd+Shift+R on a Mac). In the Home Assistant app use **Settings → Companion app → Debugging → Reset frontend cache**.
2. If the group is still missing, open **Settings → Dashboards → the three-dot menu → Resources**. Keep one `/deepal_companion/frontend/loader.js`; remove old or duplicate Deepal Companion entries, such as a second card from an earlier install. Companion updates its own entry but never deletes a resource.
3. Restart Home Assistant if you copied files by hand, and copy every `.gz` file together with its `.js` file.

## Card settings do not match Companion

1. Edit the dashboard card.
2. Check that its type is **Deepal Companion** (`custom:deepal-companion-card`).
3. Check the selected vehicle and card profile.
4. Save, then reopen the dashboard.

## A control or reading is missing

1. Check that its entity exists and has a valid state in Home Assistant.
2. Check **Card & appearance → Layout** for a hidden section or control.
3. Check **Card & appearance → Advanced → Vehicle and sensors → Entity mapping** if the wrong entity is being used.
4. For car colour and wheels, check **Card & appearance → Vehicle**, and choose Car View in **Appearance**.

## Charging text or the curve is missing

1. Check the AC/DC current and charger-connected entities.
2. Choose a charging text style under **Card & appearance → Charging**.
3. Enable **Card & appearance → Advanced → Charging records → Charging curve** for the current-session graph.
4. For an older curve, open **Settings → Data management → Import older Recorder charges**.
5. Reopen the saved charge’s curve.

A saved curve needs recorded current readings. Readings already purged before import cannot be recovered.

## A cost is missing or looks wrong

1. Open the session’s **Edit charge** popup.
2. Check its location, tariff, free setting and energy source.
3. Enter receipt kWh or total paid if you have them.
4. Save and recheck the totals.

Battery-based figures are marked as estimates. **Not priced** sessions do not count as free sessions.

## A phone notification does not arrive

1. Open **Alert Center → Delivery** and select the correct Mobile App phone.
2. Check the master switch and the individual alert switch.
3. Save changes and send a test.
4. Confirm the phone allows Home Assistant notifications.
5. Check quiet hours, severity and the away/parked conditions. If every phone has a condition that is not met, the alert waits; choose **Why isn’t it sending?** on the alert to see which condition holds it, with the current values and a **?** explanation for each. If the car was left switched on, check **Car on, not moving for** (default 30 minutes): the car does not switch itself off, so it counts as parked only after the odometer stops changing.
6. If the phone was replaced, recheck its Mobile App registration and recipient selection.
7. For Live notifications, follow the separate [requirements and test steps](NOTIFICATIONS.md#live-notifications-on-the-lock-screen).

## Preconditioning does not start, or fails

1. **“The car is switched on or being driven”** (Deepal code 1036): remote climate works only when the car is parked and switched off. Companion does not retry and hands the climate over to the driver.
2. **“The car did not answer in time”:** the car may be asleep or have a weak mobile signal. Companion asks for fresh data before every start and stop, and retries up to the number of attempts set under **Settings → Automation protection → Retries and checks**.
3. **Stop or Start was “not confirmed” although the car did change:** Companion asks the car for a fresh report after every command. If the car still does not send one within the wait time (**Settings → Automation protection → Retries and checks**), the attempt counts as not confirmed. Increase **Wait for the car to answer**, and check the Deepal Alternative integration and the car’s mobile signal.
4. **“The Deepal sign-in has expired”:** open Deepal Alternative in Home Assistant and sign in again.
5. **“Deepal refused because too many commands were sent”:** wait a little. Companion pauses before trying again.
6. **Start blocked by the battery:** check **Battery protection** under **Settings → Automation protection**. The last battery reading is refreshed before every start. If the car still does not report its battery level, the start is blocked on purpose.
7. **A schedule did not run:** check that **Scheduled preconditioning** is on (it is off by default), that the schedule is enabled, and the notification activity in **Health** for “skipped” or “missed”. A schedule that is more than five minutes late because Home Assistant was not running is recorded as missed.
8. **Remote climate stops after 15 minutes:** this is the car’s own limit. Companion never extends it.
9. **“Unknown operation” in Preconditioning:** restart Home Assistant after updating.
10. **“Vehicle unavailable” or unknown values on a Home Assistant set to another language:** update to 2.1.0 or newer and restart Home Assistant. Companion now finds the car’s entities even when they have other names or the language is not English.

## A preconditioning notification does not arrive

1. Open **Alert Center → Rules → Preconditioning messages**, choose a phone and press **Send test notification**.
2. “Sent to 1 of 1 phones” means Home Assistant accepted the message. Arrival on the phone is not confirmed, so also check the phone’s notification permission for the Home Assistant app.
3. Check the event you expect is switched on, the main notification switch is on, and the phone is selected.
4. Check **Settings → System → Logs** for “Error sending notification”, and restart Home Assistant after an update.

## The lock time looks wrong

1. The card reads the car’s cloud about every 5 minutes, and an unlock lasts only seconds, so a quick unlock and lock between two readings is never seen.
2. While the engine or power is on, the card shows **In use** and makes no lock claim, because the car may lock itself while driving.
3. **Locked after 21:14** means the car was driven since the last lock change, and it was locked some time after that moment. The odometer and the engine state are used to detect a drive.
4. The lock and engine times come from the recorded history, so restarting Home Assistant or reloading the integration does not reset them. If the recorder has no history, the card falls back to the time Home Assistant last saw a change.
5. Check the age badge on the refresh button. An old reading (yellow after 2 hours, red after 4) means the car has not reported recently; use the refresh button.

## The Deepal Card entry is missing from the sidebar

1. It is hidden by default. An administrator can turn on **Card & appearance → Advanced → App → Show “Deepal Card” in the sidebar**.
2. Reload the browser after changing it.
3. The page itself still opens at `/deepal-companion-card`, and notifications can open it.

## The card shows “Connection lost” on the phone

1. Home Assistant shows this message itself when the app was in the background for a long time.
2. The card and the Companion pages check the connection when you return and reconnect by themselves. Wait a few seconds; the data reloads without a manual refresh.
3. If the message stays, close the Home Assistant app completely, open it again and check your network.


## Colours or text look wrong after an update

1. Hard-refresh the browser (Ctrl+F5).
2. In the Home Assistant app on a phone, open **Settings → Companion app → Debugging → Reset frontend cache**, then reopen the dashboard.
3. The Companion pages and the card follow your Home Assistant theme. If a page still looks dark on a light theme, check **Profile → Theme** in Home Assistant, and tell us which page it is.

## The connection badge shows Offline or No data

1. **Offline** means Deepal Alternative reports the vehicle cloud connection as off or unavailable. Check that integration and its sign-in.
2. **No data** means the connection sensor has no state yet or was not found. Check the entity prefix under **Card & appearance → Vehicle**.

## The Settings gear is missing

1. The gear is shown to Home Assistant administrators only.
2. Check **Card & appearance → Layout → On the image → Settings button**.

## Duplicate alerts arrive

1. Check the selected receiving devices under **Alert Center → Delivery**.
2. Review enabled rules and their repeat intervals.
3. Check other Home Assistant notification rules if the same event is reported more than once.

## Fuel items are shown on an electric car, or missing on a hybrid

1. Open **Card & appearance → Vehicle → Vehicle type**.
2. **Automatic** treats the car as a hybrid when a fuel level, fuel range or fuel volume sensor exists for the vehicle prefix. If an electric car still shows fuel, check whether Deepal Alternative creates a fuel sensor for it; otherwise choose **Electric**.
3. If a hybrid shows no fuel, make sure its fuel sensors exist and the prefix is correct, or choose **Plug-in hybrid**.
4. Reload the page after changing the type. Choosing Electric only hides fuel items; no data is deleted.

## Phone notification text or times are not what I expect

1. Texts follow the Home Assistant language (**Settings → System → General**): English, Italian, Spanish, German or Greek. Other languages stay English.
2. Alerts you saved earlier keep the language they had when saved. Re-save or reset the alert to use the new language.
3. Titles and messages you wrote yourself are sent exactly as typed.
4. Times use the Home Assistant time zone. Restart Home Assistant after an update, because the notification code runs in the backend.

## An Intelligent Climate schedule was skipped

A skipped schedule is normal in these cases, and the preconditioning activity says which:

1. **The cabin was comfortable.** Between **Heat below** and **Cool above** (including both values) nothing is needed. Companion compares the cabin temperature, not the outside temperature.
2. **No recent temperature arrived.** The car was asleep and sent no newer report within 45 seconds (**temperature not current**).
3. **The climate was already on, another session was running, or battery protection blocked the start.**

A skipped schedule is not run later. To warm or cool the car anyway, press Start on the card. Nothing needs to be reset.

## The Charge plan on the card differs from the car

The card shows the plan that Companion last read from Deepal Alternative. Open **Health** to see whether the car agrees. A plan set in the Deepal app or on the car (S05 plug-in hybrid) cannot be changed from Companion: turn it off there first. **Until full** needs only a start time. Companion cannot control what the car or the Deepal service does with a plan that is no longer active.

## Vehicle data is old, missing or unavailable

1. Open **Settings → Devices & services** and check that the **Deepal Alternative** entries are loaded. Readings and controls come from them; Companion cannot create data they do not provide.
2. The car sleeps and often reports every few minutes at most, so a reading can be 30 to 60 minutes old. Use the card's refresh button once, rather than repeating commands.
3. If Deepal Alternative shows the entities as unavailable, the problem is in its connection to the car's cloud; fix it there (see its own documentation). Companion shows the connection badge as **Offline** or **No data** in that case.

## A charger shows unavailable

The charger's control and its power sensor are separate entities, so one can be unavailable while the other still reports a value such as 0 kW. Check the charger's own integration. The Charger limit acts only when the control is available.

## A charge or day is missing from the history

The history combines Home Assistant's recorder with Companion's own archive. A charge that took place while Home Assistant or the car was not reporting can show as one session with a **data gap**, or be missing. Check **Settings → Data management** for the archive status and make sure the period you selected covers the day. Deleted charges stay for 30 days under **Data management → Deleted charges**.

## The vehicle location is missing

Check that **Enable Map & Trips** is on and that a tracker is chosen in **Card & appearance → Layout → Map & Trips**, then see [Map & Trips](VEHICLE_LOCATION.md). With no position the map shows the car at Home with a red mark.

## Home Assistant shows two update entries, and one is unavailable

Home Assistant can keep an older update entry of the same repository, for example after it was renamed or added again in Marketplace or HACS. The entry that belongs to the current repository shows the installed and the latest version and works normally. An older one that stays **unavailable** is a leftover; it does not affect updates and you can remove it in **Settings → Devices & services → Entities**.

## Before reporting an issue

Include the Companion version, Home Assistant version, phone/browser, steps to reproduce and relevant log messages. Remove tokens, personal details and private vehicle information before sharing logs.
