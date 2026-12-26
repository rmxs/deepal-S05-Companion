# User guide

[README](../README.md) · [All settings](SETTINGS.md) · [Preconditioning](PRECONDITIONING.md) · [Notifications](NOTIFICATIONS.md)

## 1. Open Companion

1. Open **Deepal Companion** from the Home Assistant sidebar. For just the card, open **Deepal Card** (`/deepal-companion-card`) instead; it shows the profile you last chose in Card & appearance. On a phone it fills the whole screen; on a computer it stays a normal card.

Dates, times and numbers on the card and in the Companion pages follow your Home Assistant preferences: date format, 12- or 24-hour time, number format, language and the Home Assistant time zone. They are independent of each other: an English page can use a comma as the decimal mark if your number format says so. Changing a preference changes only what you see; saved schedules, charges, prices and other records are unchanged. The date and time pickers that your browser draws itself (for example when you edit a refuelling date) may use the browser's or the operating system's format instead; the value you pick is still saved and scheduled correctly.

The card and the Companion pages follow your Home Assistant theme, light or dark. The vehicle photo areas (Car View and the interior view) always stay dark, with white text. To show it in the sidebar, turn on **Show “Deepal Card” in the sidebar** under **Card & appearance → Advanced → App** (off by default).
2. Choose your vehicle if you have more than one configured.
3. Companion opens as the **Control Center**:
   - **Overview** — costs and energy, the next service, preconditioning, the charge target and Charge plan, charging sessions, alerts and recent car activity. Tap a widget to open it.
   - **Settings** — **Card & appearance**, **Charger setup**, **Charging profiles & tariffs**, **Alert Center**, **Automation protection**, **Comfort defaults**, **Maintenance setup**, **Data management** and **Health**. The search box and **Quick access** (Alerts, Schedules, Charge target, Charge plan) find the rest.
   - **Health** — checks, diagnostics and reports. See the [Preconditioning guide](PRECONDITIONING.md) for the climate.

### Arrange the Overview

Tap the dashboard icon beside the **Overview** title to rearrange its widgets. Each widget shows a handle in its top corner: drag it, or focus the handle and use the arrow keys (Home and End jump to the start and the end), and the other widgets move out of the way. **Save** keeps the arrangement for your Home Assistant user on this vehicle, **Cancel** leaves the dashboard as it was, and **Reset to default** restores the factory order until you save. The phone layout and the wide layout are stored separately, so rearranging on the phone never changes the desktop order. Nothing in this mode sends a command to the car.

The open screen is kept in the URL, so refreshing returns you to it. Links from older versions (`#card`, `#charging`, `#sessions`, `#notifications`, `#preconditioning`, `#logs`, `#health`) open the matching screen.

## 2. Choose and name a card profile

1. Open **Settings → Card & appearance → Profile** and use the arrow at the right of its header to open it. The badge shows whether Deepal Alternative is connected (**Active**, **Offline** or **No data**).
2. Open the arrow in **Card profile** to select a profile.
3. To rename it, edit the name in that same field and leave the field or press Enter.
4. Use **Duplicate** to copy a profile, **New profile** to start another, or **Delete** to remove one.
5. Under **Card design**, choose the **Design style**: Profile default, **Mobile**, **Tablet** or **Energy**.
6. Leave **Max width** at 0 for automatic, or enter a width in pixels.

Each dashboard card selects a profile. You can use a compact mobile profile and a wider tablet profile for the same vehicle. Charging history and charging locations remain shared.

## 3. Arrange the card

1. Open **Card & appearance → Layout**.
2. Under **Sections**, switch sections on or off.
3. Drag a section, or use its up/down buttons, to change its position.
4. Under **On the image**, choose the name, plate, range, cloud connection and update details to show.
5. Arrange the top-right buttons and main control buttons.
6. Choose the control button layout, labels, size and main-row count.
7. Choose the information tiles you want below the main card content. They form one strip: the icon in a small frame, the value with a smaller unit next to it, and the name under the value. You can add as many as you like, your own devices too. When they do not all fit, the next one shows at the edge and that side fades: swipe, drag with the mouse, use a trackpad or the arrow keys to move along the strip. A name that is too long glides slowly sideways (it stays still if your device asks for reduced motion), and tapping or holding an item works as before.
8. Drag the Info rows, or use their up/down buttons, to set their order.
9. Use the same controls to arrange your custom information tiles.

New/reset profiles use this section order: Vehicle image → Control buttons → Status → Charging → Temperature & battery → Info → Charging costs. The separate **Charging** and **Charging costs** sections start off. **Charging curve** (in **Advanced → Charging records**) starts on and appears while charging.

The charging text on the vehicle image is configured separately in **Card & appearance → Charging**.

## 4. Check the preview

1. Select **Preview state → Live** to see current vehicle data.
2. Try **Parked**, **Plugged in**, **AC charging**, **DC charging**, **Charge complete**, **Alerts**, **Doors & boots open** or **Climate on** to check those appearances.
3. Enable **Allow clicks** to interact with the preview.
4. Use the view button on the image to switch between top and 3/4 views. In the top view a parked car stands in a parking bay, and while the car is on it stands on a road: a day or a night road, following the sun. The lights the car reports are drawn on it: position lamps, headlights, tail lights, turn signals and the rear fog lamp. While the car is plugged in, the top view shows a wall charger and cable. The card does not switch views by itself. The background setting applies to the 3/4 view.
5. Return to **Live** when finished.

Simulated states use the same card display with example vehicle readings. Demo commands stay in the preview. With **Live** and **Allow clicks** selected, controls can send commands to your vehicle.

### Read the card status

- **Data age:** the small badge on the refresh button shows how old the vehicle data is (now, 1m, 3m, 1h …). It turns yellow after 2 hours and red after 4 hours. Turn it off with **Card & appearance → Layout → On the image → Last update**.
- **Lock line:** the car’s cloud is read about every 5 minutes and an unlock lasts only seconds, so the exact lock time cannot always be known. While the engine or power is on, the card shows **In use** instead of a lock state, because the car may lock itself while driving. If the car was driven since the last lock change (the engine turned off, or the odometer changed), it shows **Locked after 21:14** instead of a time it cannot know. Otherwise it shows **Locked at …**.
- **Settings gear:** the gear at the bottom right of the image opens the Companion dashboard. It is shown to Home Assistant administrators only. Turn it off with **Card & appearance → Layout → On the image → Settings button**.

## 5. Change the look

1. Open **Card & appearance → Appearance**.
2. Choose **Photos** or **Car View**, and select the default view.
3. Adjust image zoom, aspect ratio and space around the car.
4. Choose a plain background, an automatic day/night background, or a fixed time of day. The four times of day are pictures of a modern glass building. The circle under the car lights up in your theme colour when the car is locked and orange when it is unlocked.
5. Set margins and on-screen messages.
6. Set the airflow colours, the battery and fuel level colours and the colour of each live notification state in **Card & appearance → Advanced → Look → Colours**.
7. In **Appearance**, pick a **Theme colour** from nine colours. In Car View, **Neon city** is a background that changes between day, afternoon and night.
8. In **Appearance → Car View**, set **Car side** to Auto, Driver or Passenger side to mirror the 3/4 picture so the car faces the side you prefer. The plate text stays readable.
9. Open **Card & appearance → Vehicle** to change the car colour and wheels. Use **Card & appearance → Advanced → Vehicle and sensors** for custom photos, and **Card & appearance → Advanced → App** for the **Data update rate** (Live, 5 min or 10 min).

**Xmas mode (1 December to 7 January):** in Car View, tap the small round button with a tree at the bottom right of the image. It shows a winter evening with falling snow, a lit tree, lights on the car and a wreath. Tap again to turn it off. It is off until you tap it, and each device remembers its own choice. If you do not see the button, check that you are in the 3/4 view of Car View and that the cable is unplugged: it is not shown on photos, in the top view or while the car is plugged in.

Card appearance changes update the preview as you work. Check the save feedback before leaving a page. Where **Save** and **Cancel changes** are shown, save to keep edits or cancel to return to the saved values.

## 6. Use vehicle controls

1. Tap a control on the card, such as lock, windows, tailgate or climate.
2. Confirm the action if asked.
3. Check the card’s response message and the next vehicle update.
4. Open climate, cabin or tyres for the detailed controls and readings.

Every command that asks first (lock, unlock, windows, trunk, climate, lights, horn, locate and refresh) uses the same window as the lock on the car image: the current state, **Cancel** and **Confirm**, with the question underneath. To change which commands ask, open **Card & appearance → Controls**. That menu also contains the climate tile style and temperature selector. The climate-on mode is in **Advanced → Vehicle and sensors**. Available actions depend on your vehicle entities.

## 7. Set up a charging location

1. Open **Charging**.
2. Expand a location, such as **Home** or **Work**, or choose **Add location**.
3. Enter its name. Start typing to choose a suggested charging network, or enter your own name. Suggestions do not set a tariff.
4. For a free location, enable **Free charging**.
5. For a paid location, enter the price per kWh in your Home Assistant currency.
6. Choose its energy source:
   - **Battery estimate** — use the battery level increase and the configured charging efficiency.
   - **Total energy meter** — select the charger’s cumulative energy sensor.
   - **Session energy meter** — select the charger’s session energy sensor.
   - **Charger power** — select the charger’s power sensor.
7. Select the matching entity if the source needs one.
8. Set charging efficiency when using battery estimates. The field is also shown for free profiles, because it still sets the estimated kWh of those charges. When you have entered the receipt kWh of at least three charges (5 kWh or more each), Companion shows the efficiency they give under the field, with a button such as **Use 84%**. It changes only later charges, and only when you tap it.
9. Choose **Save profiles**.

Each location can use a different charger sensor. Energy sensors use Wh or kWh; power sensors use W or kW. Choose a total or session energy meter rather than a daily energy meter.

Home, Work, Free, Ionity and Public are provided as starting locations. Work and Free start as free charging. Set the other tariffs before using them.

### Apply a new price to past charges

Each saved charge keeps the price its location had when the charge was assigned, so changing a location’s price or Free setting does not change older charges by itself. After you save a new price or Free setting, choose **Apply to past charges** under that location, pick a **From** date (it starts at the first charge that still has the old price), and read the confirmation. It shows how many charges will change. Confirm to update only the price and Free setting of that location’s charges from that date. Charges with a typed total paid and manual charges keep their own amounts. Changing the date closes the confirmation, so confirm again with the new count.

### Delete a charging profile

1. Expand the profile in **Charging**.
2. Choose **Delete profile** and read the confirmation.
3. Confirm deletion, then choose **Save profiles**.
4. Use **Cancel changes** before saving if you want to restore it.

Existing charging sessions and their saved costs remain unchanged. You can delete all profiles and continue recording one-off manual charges.

Charges linked to a deleted profile show a **Profile removed** icon beside their saved location. Select it to choose another profile, then save. Cancel keeps the original location and cost. Manual charges do not show this warning.

Suggested network names include Zunder, Iberdrola | bp pulse, Repsol, Wenea and Atlante for Spain; Plenitude On the Road, Ewiva, Free To X and A2A E-moving for Italy; and PPC blue, incharge, EKO Charge & Go, Blink Charging, EV Loader and Electrip for Greece. IONITY and Tesla Supercharger are included too. You can always use your own name and tariff.

## 8. Assign a cost to a charge

While the car is charging you can change the location right away: tap the location row under the charging curve on the card.

1. Open **Charging Sessions** (**All sessions** on the Overview) and find the charging session.
2. Choose **Edit charge**.
3. Select its charging location.
4. For a receipt or a one-off charge, open **Receipt or manual correction**.
5. Enter a price per kWh, measured energy, total paid or free charging as appropriate.
6. Save the charge.

You can enter a one-off payment without creating a location. Entering **Total paid** keeps the charging profile you chose and clears the free-charging selection; without a profile the charge becomes a **Manual charge (no profile)**. A total payment overrides the calculated amount. **Not priced** means a price has not been assigned; **Free charging** means zero cost. Changing a location’s tariff does not reprice charges already assigned to it.

If a **Charging detected** reminder appears on the card, select a profile and assign it, open charging costs, or dismiss it until the next charge. Assigning the cost in Charging Sessions clears the reminder too. Enable **Card & appearance → Advanced → Charging records → Charging reminder** to show these reminders. **Charging costs** controls the separate cost block. Either block can stay off while the other is on; your saved sessions and costs are kept.

### Test the charging-detected reminder

1. Open **Card & appearance → Advanced → Charging records** and enable **Charging reminder**. Charging costs can stay off.
2. In **Live preview**, select **Charging detected**.
3. Enable **Allow clicks**.
4. Choose a sample profile and select **Assign**, or try **Dismiss until next charge**.
5. Switch to another preview state and back to reset the demo.

Preview actions do not save costs, dismiss real reminders or send vehicle commands. The sample profiles and prices are demonstration values.

On the real card, the reminder needs a finished charge that added at least the minimum set in **Card & appearance → Advanced → Charging records → Ask for a charging profile after at least (%)** (3 percentage points by default), without a data gap, and no location assigned. A charge that is still in progress does not ask. If you missed several charges, they are offered one at a time, oldest first, among the latest charges set in **Recent charges checked for the reminder** (10 by default). It is an on-card reminder. Assigning a location from Sessions clears it; dismissing a charge hides only that charge, for that user, and the next unanswered charge is shown.

**Ignore one-off battery jumps above (%)** (default 20) protects the recorded charge: a single battery reading far above the charge so far is ignored until the next reading confirms it. A real fast jump is counted as soon as one more reading agrees.

**Charge target.** Set the **Charge target** (the limit button on the Energy tile, or **Settings → Charge target**) to **None**, or a goal from **50 to 100 %** (steps of 5 up to 95, then 1 % steps). **100 %** means full: it is a valid goal, but the charger is not stopped early. A target stored by an earlier version (for example 45 or 77 %) keeps its limit and is shown as a legacy target until you choose a value from 50 to 100 %. While charging, the Energy tile shows the goal with an estimated time, for example “80 % at ~22:21”; at 100 % it shows “Full at” that time. The card itself cannot stop charging; the Charger limit can, when you connect your own charger there. For Feyree (Tuya Local) wallboxes, set **Charger type** to **Feyree (Tuya Local)** above the Stop control; Companion then finds the Start/Stop charging command and the power and status sensors itself. For a Tuya cloud integration EV charger, keep **Charger type** on **Auto (switch or lock)** (not yet tested on hardware): its on/off switch is the stop control, and the status, power (kW) and session energy sensors are used. To receive a phone alert when the target is reached, enable the charging notification and use it together with this setting in the **Alert Center**.

## 9. Browse sessions and charts

1. Open **Charging Sessions** (**All sessions** on the Overview).
2. Choose **All charging profiles**, **Not set**, or an individual charging profile.
3. Choose newest/oldest first or highest/lowest cost.
4. Select **Grid** or **Table**.
5. Use **Load more** to fetch the next six sessions.
6. Change the chart period (it opens on the weekly view) and use its arrows to browse earlier dates.
7. Hover over or touch a chart or a bar to inspect its values.

Under the header, four figures follow the chart period: **Energy from charger**, **Charging cost**, **Paid price** per kWh and the **Free charging** share of energy. The boxes in the header show all-time totals. In each session card the bar spans only the battery levels the charge covered, and the pencil edits the charge.

Filtering and sorting apply to the saved archive, including sessions that have not been loaded on screen. The grid shows three cards per row on wide screens, two on medium screens and one on phones.

The card’s **Energy** window also shows today at a glance, the history by week, month or your own dates, daily distance and estimated consumption, charges and cost assignments. Enable **Card & appearance → Charging → “Energy” sheet on the tile**, then tap the Energy tile to open it.

The **Costs** tab shows the chosen period: the total split into Electricity and Fuel, an expense chart, and the charges and refuellings below it. The **Per day** table in **History** lists each day’s distance, charging (kWh with the day’s cost), battery use and, on plug-in hybrids, fuel. Charging shows **Free** only for a charge from a profile marked free, and **Not priced** when no price is set. A tariff with a price of 0 shows 0. When some charges in the period are unpriced, the total shows a partial figure with **{n} not priced** instead of a false 0 or **Free**. On plug-in hybrids with fuel-range history, each day’s petrol use is estimated from the vehicle range and the fuel readings, and the line shows **≈** in front of the litres. An estimate that is still open is marked **Awaiting fuel reading**, and earlier estimates are adjusted automatically when a new fuel measurement arrives. Fuel that cannot be assigned to a day is shown as **Unallocated fuel** under the table, and a note says when some estimates are incomplete. Without fuel-range history, the table keeps the quantity-based daily figures (a day shows petrol use only when the fuel volume really dropped while driving). A day under 5 km shows its total kWh instead of kWh/100 km. The **How it is calculated** note explains the estimate. Below the table, **≈ x L/100 km (average)** shows the petrol used in the period you are viewing divided by all its kilometres, electric ones included. It appears when the period has more than 50 km. Tap a column header to sort by it, tap **Day** to switch newest and oldest first, and use the button under the table to switch battery use between kWh and kWh/100 km.

Prices come only from the integration. A charge without a price shows **Not priced**, never 0.

**Estimates are marked.** A drive that crosses midnight is split between the two days by the odometer readings; when no reading lies inside the drive, its distance is shared by elapsed time and the days show **≈**. The daily charging chart uses one energy basis: the charger side when every session shown has it, otherwise the energy added to the battery for all of them (the note under the chart says which). While some sessions are free or not priced, the charging cost total shows **—** until a real amount is known. A charge that was already running when you updated shows its session length instead of a partial charging time, and time lost while Home Assistant was restarting is not counted as charging time.

In the costs dashboard, the energy total is labelled **Energy from charger**. It includes charging losses, so it is higher than the *Energy added to battery* sensor. When any charge in the period has its energy estimated from the battery level rather than measured, the total is shown with **≈** in front. A charge that loses its car connection for a while stays one session. If the car never reports again, the charge closes after 6 hours at its last known reading.

### Confirm a detected refuelling (plug-in hybrids)

When the fuel-volume sensor shows a refuelling, a **Refuelling detected** strip appears on the card, with a pump icon and a badge for the number waiting. Tap it, then:

1. Check **Litres**. It is prefilled with the sensor estimate; change it if needed.
2. Enter **Total paid**. The price per litre is shown while you type.
3. Press ✓ to save.

If it was not a refuelling, tap **Not a refuelling**, then tap again to confirm. The strip is a Layout section, so you can move or hide it in **Card & appearance → Layout**. Detection needs **Refuelling detection** turned on (see [Refuelling](SETTINGS.md#refuelling-plug-in-hybrid)).

### Fuel history and manual entries

Open the **Costs** tab in the Energy window and choose **Week**, **Month** or **Custom** at the top. The refuellings of the period are listed below the chart; tap one to open its editor. Administrators can edit litres, total paid or time, restore the sensor estimate, or delete a refuelling (**Undo** is offered after a delete). **Add refuelling** records one by hand and offers to complete a nearby detected refuelling instead.

The average price is the total paid divided by the litres that have a price. Refuellings without a price stay unpriced and do not affect it. Refuellings also appear in Charging Sessions and in Car logs.

Detected refuellings are estimates. The first time detection is set up, the last 12 months of saved fuel readings are scanned once; refuellings found this way have no cost until you add one. Electric-only cars show none of this. Slow sensor updates can miss or merge a short fill-up, The JSON export includes them in a `refuels` list; importing that list does not restore them yet.

## 10. Open a charging curve

1. In **Charging Sessions**, select the curve icon next to **Edit charge**.
2. In the card’s **Energy → History → Charging sessions** list, choose **Curve** beside a charge.
3. Tap, drag or hover along the graph to inspect a recorded reading.
4. With a keyboard, focus the graph and use the arrow keys, Home or End.
5. Check **Low** and **High** for the charging-current range.
6. Close the popup using its X button or Escape.

Curves use amps over time and fit the recorded charging interval. Tap, drag or use the arrow keys to mark a reading. Battery percentages appear below the time axis when battery readings are available. The final zero reading marks the charging stop; Low/High describe the active charging current.

To display the current charge on the main card, enable **Card & appearance → Advanced → Charging records → Charging curve**. It appears while charging. Saved curves remain available from each archived charge when readings were captured or imported.

The curve is a step line: each reported current is held until the next change, so nothing is drawn between readings the car never sent. Changes smaller than 0.2 A are not drawn. A stretch with no battery progress for longer than **Card & appearance → Advanced → Charging records → A stop longer than this starts a new charge (min)** is joined by a lighter grey line; hover or touch it to see that data is missing, and when it started and ended. Turn this off with **Highlight Missing Data**. While the car charges, the line continues from the last reading to the current time and battery level, so a steady current still shows progress. If the car reports nothing new, the line is refreshed every few minutes (**Card & appearance → Advanced → Charging records → Refresh the charging curve every (min)**, default 5).

### Correct or delete a charge (administrators)

Open the charging curve from **Charging Sessions**; the tools under the graph let you:

1. **AC / DC** – change the charge type when it was recorded wrongly, for example a false DC reading at the end of an AC charge.
2. **Remove readings** – switch it on, then drag across the graph to choose a time range. The charging-current readings in that range are removed from every curve. Battery readings are kept. This cannot be undone.
3. **Delete charge** – removes the charge from the lists, totals, charts and export.

A deleted charge is kept for 30 days under **Settings → Data management → Deleted charges**, where **Restore** brings it back. After 30 days it is removed for good, together with its receipt. The bin icon next to a session does the same as **Delete charge**. A deleted charge is not brought back by **Import older Recorder charges**.

## 11. Keep and recover history

1. Open **Charging Sessions** to load available older Recorder charges into Companion.
2. If an older session is missing, open **Settings → Data management → Import older Recorder charges**.
3. Reopen the session and check its curve.
4. Use **Settings → Data management → Database backup** regularly.

Saved sessions, prices and charging readings remain in Companion’s archive after Home Assistant Recorder purges its history. Older readings that were already deleted before import cannot be recovered. Historical sensor charts can contain gaps where neither source has readings.

### Archive storage

- Recent readings stay available directly; dense sensor history older than 30 days is compressed automatically in small background batches.
- Compression keeps the original timestamps, states and units. Sessions, saved costs and captured curves have no automatic expiry.
- Retained history still uses disk space over time. Integration diagnostics include archive size and stored-reading counts.
- On an existing database, freed space can be reused by future records even if the file does not immediately become smaller.
- Download a database backup before replacing or downgrading the integration. Keep Home Assistant backups too.
- **Database backup** saves a copy to `.storage/deepal_companion.backup.sqlite` in the Home Assistant config folder. Each new backup replaces the previous file, so copy it elsewhere if you need to keep it.

## 12. Set up notifications

1. Open **Settings → Alert Center**.
2. Select your phones under **Delivery**.
3. Under **Rules**, choose **Basic**, **Recommended** or **All**, then open a category to review its alerts.
4. Send a test and confirm it reaches the phone.
5. Configure quiet hours and save.
6. Follow the [notification guide](NOTIFICATIONS.md) to customise individual alerts and enable Live notifications.
7. In **Card & appearance → Advanced → Look → Colours**, choose Red, Orange, Yellow or Green for each live notification state.

## 13. Warm or cool the car before you leave

Quick start: in the climate pop-up, use the slim line: pick **Cool**, **Comfort** or **Warm**, then **5**, **10** or **15** minutes, then **Start**. While it runs the line shows the countdown and **Stop**. The seat heating and ventilation buttons are in the Seats view.

For more options:

1. On the card, open **Preconditioning** (in **More**).
2. Move the **Temperature** and **Duration** bars, then press **Start preconditioning**. Press **Stop preconditioning** to end it early.
3. To start automatically, open **Preconditioning** in the Control Center (**Settings → Quick access → Schedules**), turn on **Scheduled preconditioning** (it is off by default), then choose **New schedule**. Pick **Start at** a time, or **Ready by** a time to start earlier. In a schedule, **Intelligent Climate** makes it start only when the cabin is colder or hotter than the limits you choose; otherwise that day's run is skipped and noted in Recent runs.
4. In **Alert Center → Rules → Preconditioning messages**, choose the phones and the events you want to hear about, then press **Send test notification**.
5. Optional: turn on **Battery protection** and choose a minimum battery level.

The car allows remote climate for 15 minutes and only while it is parked and switched off. Read the [Preconditioning guide](PRECONDITIONING.md) for every option.

## 14. Set the charging schedule (Charge plan)

1. Tap the clock button on the **Energy** tile, or the **Charge plan** tile if you added it to the Information row.
2. Turn on **Scheduled charging**, then choose the **Start** and **End** times. The window must be at least 30 minutes and at most 23 hours 55 minutes. Switching the plan off never needs a valid window.
3. To charge without a cut-off, press **Until full** next to End (S05 PHEV and S05 EV alike). The field then reads **Until full / No cutoff**. On the S05 EV the plan is saved with only a start time, as in the car and the Deepal app, and the car charges from the start time until it is done.
4. Press **Save plan**. The tile shows the plan and **Health** checks that the car agrees.

On the S05 only one plan stays active. Once the car confirms the plan you saved, Companion deletes older plans that are still on. Plans that are off stay, and nothing is deleted after a change in the Deepal app or in the car.

The window opens only when the car has the schedule entities from Deepal Alternative. A plan set in the Deepal app or on the car (S05 PHEV) cannot be changed here: turn it off there first.

### Prepare one departure

Open **Departure** from the line at the end of the **Charge plan** or **Climate** window. You can also add a **Departure** control button in **Card & appearance**.

1. Choose the time you leave, with − and + or by tapping the time. It can be up to 24 hours ahead.
2. Switch on what you want: charging, the cabin and the driver's seat heating. Tap a line to change its target, temperature or level. The seat is heated together with the cabin.
3. Read what will happen: when charging starts, when it is ready and when the cabin starts. If there is not enough time, the window says how far it will get.
4. Press **Prepare it**. Nothing is sent to the car before that.

The car has only one charge plan, so Companion sends a temporary one and puts your normal plan back 5 minutes after the departure, or at once when you press **Cancel the departure**. If you change the plan yourself in the meantime, yours stays. If the normal plan cannot be put back, you get a message with its times, and the window offers **Put my normal plan back**. If the car still has the temporary plan on behind your normal one, Companion sends your normal plan once more, which removes it, and tells you if that did not help.

Keep Home Assistant running until the normal plan is back: while it is off, the temporary plan stays in the car and repeats every day. Cancel a prepared departure before you remove or disable Companion. A departure can be prepared by everyone who may control the charge plan and the climate of the car.

## 15. Read the car logs

Open **Car logs** from the recent car activity on the Overview, or search for it in **Settings** (the search also finds every single setting; see [Searching the settings](SETTINGS.md#searching-the-settings)). The page opens at today and shows the day from left to right.

- **The line on top** says how the car is now: secured or not, what is open, and the battery.
- **The board** has one row for each part of the car: Unlocked, Doors, Windows, Trunk, Driving, Charging and Warnings. Hood, Climate and Refuelling appear on days when they have something. A bar shows from when to when; the number at the right is how often. A thin mark is a single moment, or a change whose other half the car did not report.
- **Tap or slide** to a time. The card below says what happened there: which doors, how many times, the distance of a drive or the energy of a charge. With a keyboard, the arrow keys go from event to event.
- **Every change with its time** opens the exact list, to the second.
- **Another day:** use the arrows beside the date, or the calendar. The log keeps 30 days.

The Driving row needs a car that reports its trips. The page only reads what Companion has recorded; nothing is sent to the car.

## 16. Open a statistics window

Tap a number tile on the card, such as **Odometer**, **Fuel**, **Inside** or **Humidity**. Choose **7 days**, **30 days** or **12 months** for the chart. The figures below show distance (today, this week, this month), fuel used and the last refuel, or the average, lowest and highest value. Touch the chart to read one point. Sensors without long-term statistics show up to 30 days.

## 17. See your real range

1. Tap the big range number on the card.
2. Choose **7 days**, **30 days** or **12 months** for the chart. Plug-in hybrids also show the petrol tank level as a dashed line.
3. Read the figures under the chart: **Efficiency** (your real range compared with the car’s figure), **Per 1% battery** (real kilometres per 1 % of battery) and **Per 100 km** (battery energy in kWh, plus petrol in litres on hybrids). Once there is enough data, bars show the real range by outside temperature.

The car’s own range is only the battery level times a fixed factor, so Companion works out the real range from the kilometres you drove and the battery you used. Short trips count. Trips with the engine running, trips that end below 15 % battery and trips with charging in the middle are left out, so a few days of driving are needed before the figures settle.

### Miles instead of kilometres

There is nothing to switch on. Companion looks at the unit your **odometer** has in Home Assistant: with `mi`, every distance is in miles, speeds are in mph, energy and petrol use are per 100 mi, the cost is per mile, and maintenance follows the official service schedule of the United Kingdom. With `km`, nothing changes.

To change the unit, open the odometer in Home Assistant, choose the gear, and set **Unit of measurement** to `mi`. That is the only one to change: the ranges, the limit of the **Low fuel** alert and the full-tank range in the settings follow the odometer, even when their own sensors still report kilometres. A sensor that already reports miles is not converted again. You can go back to `km` in the same way; nothing you saved is changed.

## 18. Check that everything works

Open **Health** at the top of the Control Center. It lists the vehicle sensors, the charging recorder, the database, notification devices, the last notification and charging prices, each marked OK, Warning or Error. Passing checks are folded into one **N checks passed** dropdown; failing checks and the Charge plan stay visible. A problem says what is wrong and what to do, in the Home Assistant language where a translation exists. Electric cars are not checked for fuel sensors. A pulsing red dot on the button means a warning or error. The page only reads; it never changes settings or sends a notification.

In the **Alert Center**, choose **Why isn’t it sending?** on an alert to see why it is or is not being sent right now: switches, condition (each part with its current value), delay, send limit, repeat, quiet hours and devices. Tap **?** beside a line to learn what the sensor is and when it changes.

The notifications button on the card shows a red number for alerts you have not opened yet. It is saved per Home Assistant user and clears when you open the list.

## 19. Read the Energy and Costs window

The battery tile opens one window with three tabs: **Today**, **History** and **Costs**.

**Today** answers the everyday questions:

1. The car now: **Battery**, **Petrol** (plug-in hybrids only), the ranges and the last charge. While charging, the finish time comes first. **≈ N days of your usual driving** compares the electric range with the distance you normally drive on the days you drive; it appears once there is enough history.
2. **Without a price**: charges and refuellings that still need a price. Administrators can tap one of their charging profiles to price a charge, or **Enter cost** for a receipt. The card disappears when everything is priced.
3. **This month**: the total, its electricity and fuel parts and, when every item is priced, the cost per kilometre.
4. **Last 7 days**: the distance of each day, with a dot on days that used petrol.

**History** reads from top to bottom:

1. The period: **Week** and **Month** are calendar weeks and months, with arrows for earlier ones. **Custom** opens your own dates and has a **Last 30 days** button. History and Costs share this choice.
2. The figures of the period: distance, average consumption, energy added and, on plug-in hybrids, petrol used.
3. **Per day** and **Charging sessions**.
4. **Battery and petrol level** (the chart) and **How it is calculated**, folded until you open them. The chart has the series switches, the Auto or 0–100 % axis, and Lowest, Highest and Latest.

**Moving around zoomed charts.** Battery & Petrol History, the live and saved charging curves and the Costs daily chart use the same navigation. On a touchscreen, pinch with two fingers to zoom, drag horizontally with one finger to move, and drag vertically to scroll the page or popup; a tap still shows the reading. With a mouse, hover or click to inspect, drag with the left button while zoomed, Ctrl + scroll (⌘ + scroll on a Mac) to zoom around the pointer, and scroll normally for the surrounding popup. On a trackpad, a horizontal swipe moves a zoomed chart. With a chart focused, Shift + Left/Right Arrow pans it by a tenth of the visible span; plain arrow keys keep their existing point inspection. The Reset zoom button restores the full period.

**Custom dates.** Press **Custom** (the calendar icon), then choose **From** and **To**. Both days count, so the same day twice is one day. Future dates are refused. **From** and **To** sit in one row with the check button (**Apply**) and the cross button (**Cancel**); the day count and the year are under them. Apply stays off until the range is valid. Cancel keeps the period you already had. Companion asks for new data only when you press **Apply**; editing the dates changes nothing by itself. The chosen period is saved to your Home Assistant account for this car, so it comes back when you open the window again. An old saved range that is no longer valid falls back to Week.

The range uses your Home Assistant time zone and whole calendar days. A range that crosses a clock change, a month, a year or 29 February still covers exactly the days you picked. It can cover at most one year.

**The same calendar in more places.** **Energy Insights** on the Control Center's Overview, the Control Center's Energy window and the card's Energy window offer **Week**, **Month** and **Custom**, with **Last 30 days** inside **Custom**. The period statistics of the All sessions page offer **Weekly**, **Monthly** and **Custom**. Each one opens the same calendar and shows the applied range with an Edit button. Every figure of that place follows the chosen days: the totals, the charts, the session list and the comparison with the previous period. Each place remembers its own choice. **Explore** in Energy Insights opens the Energy sheet on the range you chose there; closing the sheet brings the Overview's own range back.

**Costs** shows the chosen period: the total with the distance and the cost per kilometre, the electricity and fuel split, the expense chart and the **Transactions** list. Every figure follows the chosen days, including the refuelling list. The columns of the chart follow the length of the period: hours of a day for one or two days, days for up to two weeks, weeks for up to about four months, and months for a longer range. Tap a column to read it, tap a charge or a refuelling to edit it, and use **Add refuelling** on a plug-in hybrid. When every recorded charge is free and there is no other money in the period, the chart is replaced by a small summary of the sessions, the energy and the cost. **Charging profiles & tariffs** opens the locations and prices in the same place.

On a wide screen the cards sit side by side. The tab bar stays in place while the content scrolls.

### Understand the energy and cost figures

- **Energy added to battery** is what reached the battery. **Energy from charger** is what the charger delivered; it includes charging losses, so it is higher.
- **Measured or estimated.** Energy is measured when your charging location has an energy meter (**Total energy meter** or **Session energy meter**) or when you enter a receipt (**Receipt energy**). Otherwise Companion estimates it from the battery level (**Estimated from battery**) or from the charging power (**Estimated from power**). Estimates are marked, and totals that include one carry a **≈**. They are not laboratory measurements: the battery estimate uses the battery capacity and efficiency you set.
- **Free, paid and not priced.** A **Free charging** location costs nothing. A paid location uses its price per kWh. A charge with no price is **Not priced**: it is never treated as free or as zero, it is left out of cost totals and averages, and the total shows an unknown value until you add a price. A refuelling that is waiting for its price shows **Cost pending**.
- **More than one currency.** Amounts in different currencies are never added together; the window says **Different currencies are not added**.
- **Cost per kilometre** is the total of the period divided by the distance driven in that period (from the odometer). It is hidden when the total is unknown or some items are not priced.
- **Charging time.** A session shows its elapsed time and, separately, the time Companion actually saw charging. If the car stopped reporting for a while, the session keeps a **data gap**, and the charging curve draws that stretch as **Missing car data**. The energy is still the battery level gained.
- **History.** The charts combine Home Assistant's history with Companion's own archive. Periods before Companion was installed, or before the car reported, may have no data.

## 20. Change the card in Card & appearance

Open **Settings → Card & appearance**. The window has one row of tabs and a **Live preview** beside them on a wide screen (on a phone the preview is its own tab):

| Tab | What it holds |
|---|---|
| **Layout** | Sections, their order and their switches, what is shown on the image, the top-right buttons, information tiles and **Map and trips** |
| **Appearance** | Style, car image or Car View, background, zoom, spacing and messages |
| **Controls** | The control buttons, their order, size, labels and action confirmations |
| **Charging** | Charging on the card, the Energy tile and refuelling on plug-in hybrids |
| **Vehicle** | The vehicle name, type and fuel tank capacity |
| **Advanced** | App, vehicle and sensors, look, colours and the charging-record settings |

The **Card profile** selector at the top chooses which profile you are editing. Changes are saved to that profile and appear on every card that uses it. The preview uses live data and simulated states, so you can try a charging-detected reminder or a locked car without touching the vehicle.

## 21. See the car on the map

**Where:** **Card & appearance → Layout → Map and trips**, and then on the card itself in the display mode you choose.

**What it does:** shows the car on Home Assistant's own map, using one `device_tracker`. Home, Work and your own zones come from Home Assistant. There is no address lookup and no outside service.

**How to use it:** turn on **Enable Map and trips**, leave **Location entity** empty to let Companion find the vehicle's own tracker (or choose a tracker yourself), then pick a display mode:

- **Embedded** — a compact map inside the card.
- **Expandable** — a location strip that opens the map.
- **Popup** — one read-only button that opens the location window.
- **Hero map** — a button on the vehicle image that switches it between the car and the map.
- **Trips** — a strip with the place, how long the car is there, and today's trips and kilometres. It opens **Map and trips**. It also works for a car without a position.

**Map and trips:** **Now** shows the car, directions to it in your phone's maps app, and the last trip. **Trips** shows one day at a time; use the arrows, or tap the date for the calendar and choose a first and a last day (up to 366 days; choose the same day twice for one day). The optional **Trips** control button opens the trips directly, also when Map and trips is off; switch it on in **Card & appearance → Layout → Control buttons**. Tap a trip for its distance, duration, average speed, battery and petrol. A car that does not report its position shows a week with a bar for each day instead of a map. A dash means the car did not report the value. "Before" and "about" mark times that are not exact.

**Lines on the map:** an administrator can turn on **Save trip lines** under the list of trips. Companion then keeps where the car drives for 90 days, only in this Home Assistant. **Delete saved lines** removes them all; the trips stay. The switch appears only for a car that has its own position entity.

**Prerequisites:** a tracker that reports GPS coordinates, and the zones you want to see. **Trips** needs only the odometer. Phone and person trackers are never chosen automatically.

**Limits:** the map is read-only and sends nothing to the car. The car is a small top view that points where it was heading. With no usable reading it is shown at Home with a red exclamation mark (turn **Hide when the location is unavailable** on to hide the map instead). There is no street address, and street-level accuracy depends on the tracker. Full detail: [Map and trips](VEHICLE_LOCATION.md).

## 22. Charge target, Charger limit and Charge plan

These three are different controls. Use the one that answers your question:

1. **Charge target** — *how full do I want the battery?* Open **Quick access → Charge target** in Settings, or the Charge target control on the card. Choose **None**, or 50–100 % (steps of 5 up to 95, then 1 % steps). **100 %** means full. A stored 45 or 77 % from an older version keeps working and is labelled as a legacy target until you save a new value.
2. **Charger limit** — *should Companion stop my charger at that level?* Open **Settings → Charger setup → Charger limit**. Follow the three steps: pick your charger, check how charging stops, then start with **Dry run** to watch what it would do, then turn the real control on. It acts only when the car is plugged in and charging and the battery has stayed at or above the target for about 45 seconds.
3. **Charge plan** — *when may the car charge?* Open the **Charge plan** tile, the Energy tile or **Quick access → Charge plan**. Set a start time and an end time (30 to 1435 minutes later), or **Until full** on the plug-in hybrid and on the S05 EV with a start-only plan. Until full needs only a start time and no end time. A plan saved in the app can always be switched off.

All three need Home Assistant administrator rights to change, and everyone can read the result. The settings reference lists every option and default: [Settings reference](SETTINGS.md).

## 23. Track maintenance

Maintenance reminds you when services are due. It is an aid and does not replace the manufacturer's official service requirements or your workshop's advice.

1. **Set it up once.** Open **Settings → Maintenance setup** (administrators) and enter the purchase or delivery date and the mileage at delivery, then either **New vehicle, no previous service** or the date and mileage of your last service. Choose the **Drive** (two-wheel or four-wheel) in the vehicle settings, because the front gear oil applies only to four-wheel drive. On a plug-in hybrid you can also choose **Driving conditions**.
2. **Read it.** The Overview's Maintenance widget and the card's Maintenance window show the **Next service**, its status, one ring for the **remaining days** and one for the **remaining kilometres**, and when each is due. Below it the **Service timeline** groups items that fall due together. Every group starts closed, on the Maintenance page and in the card's window; a tap opens it.
3. **Record a service.** Choose **Record Service**, tick the items that were done, enter the date and mileage (for a past service, the mileage of that day) and, if you like, a cost and notes. Recorded services restart the deadlines of the items they cover. You can edit or delete a record later.
4. **Adjust intervals.** The schedule comes from the official Deepal S05 manual and applies to the electric car and the plug-in hybrid; petrol-engine items appear only on a plug-in hybrid. You can switch items off or on and set your own **Custom mileage interval (km)** or **Custom time interval (months)**.
5. **Reminders.** Companion tells you when an item becomes due soon, on the phones you choose in the maintenance **Reminders**. If none is chosen, the phones of your enabled notifications are used.

Only an administrator can change maintenance; everyone can read it.

## Saved settings and updates

Your card profiles, notification preferences, charging locations and saved sessions are stored in Home Assistant and retained during updates. The dashboard remembers the selected card profile in your browser for your Home Assistant account. The Energy window remembers its period (Weekly, Monthly or a custom range) in your Home Assistant account, for each car and for each place: the Energy tab, the Costs tab, Energy Insights, the Energy history of the Control Center and the All sessions statistics each come back with their own choice. After changing Notifications, choose **Save Changes** and wait for the confirmation before leaving.
