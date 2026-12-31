# Changelog

## Unreleased

### Improvements
- **Settings are grouped by subject.** The Settings page shows four groups: Card & comfort, Charging & costs, Alerts & trips, and Car & app. Every page is still there, and the search works as before.
- **App has its own place.** Data update rate, Card page and Sidebar moved from Card & appearance → Advanced to **Settings → App**, because they apply to every car and every card profile. Card name is now under Advanced → Look. Your saved choices stay as they are.
- **You can see what a change affects.** Card & appearance says that changes belong to the profile you are editing, and names the settings that all profiles of the car share.
- **Limits are checked on the server too.** Battery and fuel colour levels, image zoom and the charging curve times are now refused outside their limits, as the card already did.
- **Health has one entry.** The duplicate Health tile is gone from the Settings list; Health stays in the Control Center bar, and the settings search still finds the Health checks.
- **Card name and Vehicle name are explained.** The docs say that the Vehicle name is set when you add the car, while Card name only renames this card profile.
- **Guide pictures show 2.3.0.** The Overview and Settings pictures are new, with the grouped Settings page.
- **The Control Center gear is for everyone.** A person who is not an administrator now sees the gear at the bottom right of the card. It opens the Control Center read-only, from the gear or from the sidebar; changing settings still needs an administrator.
- **A small arrow shows that the information strip has more figures.** When some figures are off the edge, a small arrow appears on that side of the strip. It stays away when all figures fit.
- **Move and delete buttons say what they move.** Screen readers now hear the row name, for example "Move Lock up" or "Delete Tyre FL". The small move and delete buttons in the lists have a 44 px tap area around them.

## 2.3.0 — Stable

### New Features
- **Valet Guard.** Hand the car to a valet and keep an eye on it from the card. The **Valet** button is on by default; switch it off under Card & appearance → Control buttons if you do not need it. The window shows whether the car is parked and locked, for how long it has been handed over, the last event and the last signal from the car. Press **I handed the car over** and later **I got the car back** for a summary of the trip, the battery, the openings and every change with its time. While the session is active, a line opens the same window, even when the button is hidden on another phone. The line is a section under Layout → Sections: you can move it and switch it off; existing profiles keep it right under the control buttons.
- **Valet alerts and settings.** Under Alert Center → Security & openings there is now a **Valet** line. Choose if you want a message when the car unlocks, when something opens, when it moves more than 1, 2, 3, 5 or 10 km, or when the battery drops by 5% (not while charging). The messages go to the phones chosen in Departure and only while Valet is active. These settings are kept when the Alert Center saves or applies a preset.
- **Valet in the car log.** A Valet row in the daily board shows each session from start to end; an active session runs to now, and a session over midnight appears on both days. Tap it for the real start and end, the trip, battery, openings and notifications, and every change with its time.

### Bug Fixes
- **Back returns you to your place.** Going back from an inner page (an alert, a service record, a schedule, the icon picker) now returns the window to where you were, instead of the top.
- **The picture fills the hero on the phone page.** Under the car the photo no longer stops with a straight line, also with Roomy space around the car: the soft lower edge and the floor now go on to the bottom of the hero. The car, the costume and the light ring stay where they were. The bunny's ears, the hat and everything else a costume puts on the roof are shown whole; they no longer fade out at the top.
- **A Valet sign beside the car.** While Valet is active, a small sign with the key stands on a post beside the car in the picture. From above, while charging and in the photo styles a green key sits beside the lock instead. It does nothing when tapped, it is hidden in the settings preview and on the map, and it stays when the Valet line is hidden in Layout → Sections.
- **Valet and car log fixes from the trial.** The Valet button is on by default for new and old profiles; a profile that hides it keeps it hidden. The line while Valet is active can be moved in Layout → Sections and switched off; old profiles show it under the control buttons. The car log now draws only the rows that have something on that day, and an empty day has no board. Valet durations count minutes by the clock, so 10:37:11 to 10:40:10 says 3 minutes. The first Valet window keeps the big button below the notice, and an active session with no event no longer says “Last event”.
- **Valet window, car log and settings polish.** The Valet header picture now fills the window width. A car log Valet session over several days shows both dates, a duration in days and hours, dates on its changes, and an active session says since when. On a car that counts miles, the Valet line and limit buttons in Alert Center show miles while the saved limit stays in km.
- **Valet alerts get their icons, and the Valet note is right.** Every alert row in Alert Center → Rules now shows an icon that matches what it alerts about, in the same size and colour as the Valet key, from one icon list. The line under Valet now says the messages go to the phones chosen in the Alert Center, which is where they are actually set.

### Documentation
- **The README shows 2.3.0** and its what's new section now lists Valet Guard, Valet alerts, Valet in the car log, Back keeping your place and the full-height hero picture. The 2.2.0 notes stay below as **New in 2.2.0**. The README header picture (`docs/images/header.webp`) is made again for 2.3.0 with the same design and fresh screens of the 2.3.0 app. A new picture for Valet Guard (`docs/images/feature-valet.webp`) shows the card with Valet active, the sign beside the car and the Valet line.

## 2.2.0 — Stable

### Improvements
- **The car dresses for the season.** New costumes for the Car View, from the side and from above: New Year, Carnival, Easter bunny, Summer, Halloween, Ghost and Tron, next to the Christmas one, which looks the same as before. Choose one under **Card & appearance → Appearance → Costume (Car View)**. **Automatic**, the normal choice, follows the calendar and shows the dates of every period for your country; **No costume** keeps the car as it is. The costume stays on while a door, a window, the hood or the trunk is open, and what is open is always seen; the Ghost's sheet lifts off it and falls back when it is closed. The setting is for the car, so it is the same on every device. The small tree button left the picture. Only the costume in use is downloaded, and it stays still with reduced motion.
- **The round climate button shows the way to the temperature you chose.** While the climate runs, a thin light stands behind its edge, blue when it cools and orange when it heats. The light spreads as the inside temperature gets closer and closes round the button when it is there. When the climate starts, the number runs from the inside temperature to the target, which is now large inside the button instead of a line of text. It stays still with reduced motion.
- **The car's background follows the time of day by default.** A newly added car starts with **Automatic** instead of **Black** under Background (Car View). A car you already have keeps what it shows now.
- **The climate window has a new control: one point for temperature and time.** Move it right for warmer and up for more minutes, for example 25° for 10 minutes. − and + change each value step by step. Nothing is sent while you choose; **Start** sends both at once.
  - **Start asks once.** With **Climate** on under **Ask for confirmation**, you confirm the temperature and the minutes. With it off, you hold the button to start, so a touch by mistake does nothing.
  - **It turns off by itself** after the minutes you chose, from 1 to 15. While it runs, the point falls with the time that is left, and moving it sideways changes the temperature at once.
  - Your last choice stays, also after you close the window. **Departure** and **Schedules** are at the bottom. The power button and the Preconditioning button left the picture.
  - The setting **Temperature selector** (Wheel or Bar) was removed, because there is no wheel or bar any more. **Confirm temperature change** is now only about − and + on the Climate tile. With a **Climate on-mode** of your own, or a temperature below 18°, there are no minutes to choose and the car decides when it turns off.
- **The air in the climate window looks like real air.** It leaves the vents softly, spreads, curls and fades, instead of repeating lines. The air is pale, with a tint of colour at the vents that glides from cool to mild to warm with the temperature you choose; the colours and limits of **Airflow colours** still apply. The point and the temperature have the same colour as the air. It stops when nobody sees it, and stays still with reduced motion.
- **Trips show consumption, and whether the line came from the car or your phone.** With the arrows under the map you go through the trips of a day one by one: the map shows only that trip, with its average consumption, the battery it used and the petrol. The list shows the average of each trip too. A small mark says **Car GPS** or **Phone GPS**. It is kept from now on, so older trips stay as they are, without the mark.
- **Energy Insights stays compact on a wide screen.** With **Combined** chosen, a refuelling made the first row of the Overview much taller. The charts for electricity and litres now stand side by side, and the choices for the view and the period share one line. Nothing was removed.
- **The car icon now looks like the S05.** It replaces the old one on Car image and Car View in Card & appearance, and in the list of icons for your own items.
- **Power has its own window.** Tap **Power** in the information row to see whether the car is on or off and since when, with a bar for each of the last seven days. Tap a day for the times it was on. Short gaps, such as a restart of Home Assistant, are left out, so the time shown is when the car really changed.
- **The settings search opens the exact setting.** A result inside a closed step or fold, such as those of Charger setup and Automation protection, opens it and marks the setting. **Data update rate**, **Card page** and **Sidebar** can now be found too.
- **Number fields explain a value they cannot save.** Tyre limits must be between 0.5 and 6 bar, with the minimum below the maximum; before, any number was saved. The other number fields show their allowed range instead of changing your number without a word. Limits you already saved stay as they are.
- **Small buttons in Card & appearance are easier to tap:** − and +, the colour dots, the arrows and the icons.
- **"New sensors" was removed** from Card & appearance and from the Diagnostics window. It could only list or ignore a sensor, never add one.
- **Custom dates are chosen in one calendar.** Tap the first and the last day in the same floating calendar, in either order; the days between are marked. The check mark applies them, **Reset** clears them, and a tap on the month opens a list of months. It replaces the two separate date fields wherever a custom period is chosen, on the card and on the Companion page. Your saved periods and **Last 30 days** stay as they are.
- **Buttons and options no longer shrink when you press them,** and the choice slides the same way in every choice bar of the card and the Companion pages (Edit and Live preview, Health, Alert Center, Energy and the others). Switches move the same everywhere.
- **Charging Control is easier to read.** The target ring is almost twice as large and opens the target window. The charger and the Charge Plan have one row each. While the car charges, the ring also shows the battery on its way to the target, with the charging power, and both follow the charger by themselves.
- **Every section of Card & appearance has its own icon,** in all six tabs. Before, only the three colour sections had one.
- **Clearer colour settings** (Card & appearance → Advanced → Look). Airflow, Level and Notification colours have a new, compact look. Each row says which temperatures or percentages it covers, and a labelled preview of the temperature, battery and fuel bars follows every change at once. Notification colours are chosen with four colour dots, with a check mark on the one in use.
  - Limits that are out of order, or a percentage outside 0 to 100, are explained next to the fields and are not saved. Before, a wrong order was saved as it was. Your saved colours and limits stay as they are.
- **Simplified Map & Trips settings with clearer grouping, shorter labels and contextual help.** Three groups: Location source, Phone fallback and Display. The long texts are behind a **?**, and only the chosen display mode is explained. No setting was removed and your choices stay. The search still finds the earlier names. In English, "Map and trips" is now "Map & Trips" everywhere.
- **Summary of Map & Trips: the map fills more than half of the tile,** up to its edges, with the car in its clear part at the left. It fades out to the right, behind the text. **Map button on vehicle image** is now a switch of its own: it works with every display mode, or alone.
- **Display mode of Map & Trips is only about the part on the card:** Expandable, Popup or Summary. **Hero map** became the switch above, and a card that used it keeps its button. **Embedded** was removed; a card that used it shows the Summary. **Hide unavailable location** now works with the Summary too.
- **Diagnostics always checks every warning the car reports.** The list where you chose them is gone from the settings, and an older choice no longer hides a warning. The **Sensor settings** button left the Diagnostics window.
- **The car's position from your phone, for a car that gives none.** In Settings, under Map & Trips, leave Vehicle location on Automatic and choose your phone under it; its sensor that shows you are in the car (Audio Output with CarPlay, or Android Auto) is filled in for you. While the car's own tracker gives no position, the phone's is used only while you are in the car, and the marker stays where you left it. Trip lines follow it too. It counts only while this car's odometer moves, so another car with CarPlay changes nothing. Android phones can use Android Auto or the car's Bluetooth name. Off until you choose a phone and the sensor. In detail:
  - The marker stops when the car is switched off, also when the phone keeps saying CarPlay. The phone's own position is never shown on the map, not even while the setup is incomplete, and with two cars each one shows its own.
  - Positions from the start of a drive are kept when the phone reports CarPlay late, and a position keeps its real age after a restart of Home Assistant. A corrected odometer does not count as a drive.
  - **Automatic uses the car first, then your phone.** With Automatic you choose the phone right under it, or **No device**. Choosing the car's own tracker means only the car: the phone is switched off and its settings are hidden, in every profile. The lists show every device that gives a position (phone, tablet or anything else) and leave out the ones that give none.
  - Until the first drive the card says that the car appears after the next drive, and what is missing when the setup is not complete.
- **Vehicle location (it was Location entity) is now a list of names.** It offers only trackers that give a position (a phone, a tablet or another GPS unit) and the car, the car's own first. A sensor such as the phone's address, or a router tracker, cannot be chosen. OwnTracks and GPSLogger count as GPS units and are used as they are; the Home Assistant app and iCloud count as phones.

### Bug Fixes
- **Leaving the climate button never stops a climate that somebody else just started.** If the climate started from the Deepal app, a schedule or another phone while your finger was on **Hold to start** or **Start**, the button turned into **Stop** under it and lifting the finger sent Stop. Now that touch sends nothing; a new tap on Stop stops it.
- **Humidity and the other number tiles always open our own window,** also while the car gives no value. Before, a tile without a current value opened the Home Assistant window, although it still showed the last known number.
- **The information row stays where you left it** when you open one of its items and close it again. It could jump back to the start. It also keeps its place when the dashboard shows the card again, and at its end when a value gets longer.
- **The card's own page no longer goes back up on an iPhone** when you scroll to its end and a new reading arrives. It also returns to where you were when you come back to the app.
- **The card no longer moves up and down while you use it.** The text under a button that waits for the car keeps to one line, and the choice of the charge location closes smoothly.
- **While the car charges, only the numbers change.** The charging block was written again at every reading, and a tap on the cost could be lost. When the car's signal is lost, the block stays for up to a minute instead of disappearing at once.
- **The preview in Card & appearance is built once per choice,** and its pictures have their space before they load.
- **A confirmation asks about the button you pressed.** The question, such as **Refresh data?** or **Sound the horn?**, is now the large text, with one line under it about that action. Before, most of them showed **Locked** in large, whatever you had pressed.
- **Settings: the search field and the shortcuts fit a 320 px wide phone.** They ran past the right edge.
- **Health opens Entity mapping at the right place** in Card & appearance → Advanced.
- **The first setup names the right menu** for colour and wheels: Card & appearance → Vehicle. In Charger setup, the first field is now called **Charger device**, so it is not mistaken for **Charger type**.
- **The question marks of the settings are aligned.** Beside a heading they stand at the right edge, before a switch or a value right next to it, always level with it and never on the field below. This holds for every tab. The one of Vehicle location moved to its heading, Location source.
- **Changing the order of the Companion cards leaves no empty half.** A full-width card goes above or below a whole row, never between two small cards, and a small card takes the cards of its row along. An order you already saved with a gap is shown without it. On a tablet the card under your finger is smaller, and the cards that go with it are tinted.
- **Data update rate: the green mark moves to your choice at once.** It stayed on the old one until something else changed, as if the choice was not saved.
- **Windows of the card use the height of a tablet or computer screen.** They scroll only when their content does not fit; before, they stopped at 70% of the screen.
- **Charge plan: Save can always be reached.** On a low screen the window now scrolls.
- **Windows open beside the Home Assistant sidebar, not behind it.** With the sidebar open, for example on a tablet, the windows of the card and of the Companion page are centred in the space that is left.
- **Charge plan shows one plan: the one the car follows.** Older records the car still lists are folded under **Older records**, and one that is still on is shown as a warning. "Verified" stands only at the plan that is checked, and "On" no longer appears at every plan saved in the Deepal app when only one is on.
- **Charge plan: "Waiting for the car" goes away by itself.** The Control Center shows the car's answer as soon as it is read, about 40 seconds after you turn on or change a plan. Before, it stayed until you refreshed the page. Nothing more is sent to the car.
- **Settings: the confirmation buttons have their heading again,** Ask for confirmation. They looked like part of the waiting effect above them. Every section that was joined to another one shows its own name too (Car View, Margins, Entity mapping, Charge detection, Charging curve and others).
- **Map & Trips settings:** every **?** stands in one column, level with its name, and the phone’s sensor is shown without the phone’s name so it is not cut.
- **Map & Trips in Settings opens at its section.** The page could stop on the way when data arrived late, so on a phone the section was barely visible. It now goes all the way there.
- **An open list in the settings stays open.** Data that arrived late redrew the page, and the choice was lost.
- **A row of choices that wraps** marks only the chosen one, for example Display mode on a phone.
- **Names from Home Assistant are no longer translated** in the lists of Map & Trips.
- **A charging target that could not be saved is no longer shown as saved.** The window stays open with your choice and the error.
- **Departure: the seat line says Off while its switch is off,** and choosing a level switches it on. When only the earlier charge plan could not be put back, it is a warning, not a failed departure.
- **The value picker opens with the stored value,** not with one you cancelled before.
- **Diagnostics:** a warning is no longer counted as a problem, and the Add button that did nothing is gone. Ignore stays.
- **The climate question says what will happen:** turn on or turn off. A button the car does not offer no longer puts an alert dot on More.
- **The charging curve window is fully translated,** and Settings no longer shows a Customize button without effect.
- **Trips: the latest is on top,** and a stop of up to 10 minutes no longer starts a new trip (it was 5). This also counts for the trips you already have.
- **The end of a charge is the same everywhere.** With a charge target under 100% that is still ahead, the card, Energy and the live notification all show when the target is reached. Without one they show when the battery is full.
- **Average use is calculated one way everywhere:** what was used, divided by all kilometres. A trip that used both battery and petrol now shows both figures.
- **Cancel the departure asks first.** Nothing is sent before you answer Yes.
- **Closing a window with changes you did not save asks first,** in Charge plan, Departure and the value picker.
- **No seconds in the times** of the notification details.
- **The icon of a place on the location button** (for example Home) is centred and as large as the other icons.
- **Clearer words:** Save in the protection window, "Sending…" or "Saving…" while a window works, Now for the car's present use in Energy today, one word for warnings in Greek and German. The buttons of the car views have a name for screen readers, and the (i) of Range is shown only when it opens something.

### Documentation
- **A new user manual, task by task.** The [user manual](docs/USAGE.md) now answers "how do I do this?": where to go, what to press, what you will see, and what to do if it does not work. It has a list of tasks at the top, phone pictures of the real windows, and a large part for problems.
- **Old directions corrected.** The guides for preconditioning, notifications, troubleshooting and settings named menus and buttons that have moved since 2.1.4.

## 2.1.5 — Stable

Deepal Companion 2.1.5 shows **miles everywhere** when the odometer of your car counts miles, and corrects small faults in the Costs tab and the charging profiles. After updating, restart Home Assistant and refresh the page (see **Update Companion** in the [installation guide](docs/INSTALLATION.md)).

### Bug Fixes
- **Energy, Costs tab: the window keeps its place.** While the car charged, each refresh sent the window back to the top, and a refresh that was already running could remove a refuelling you were typing. A refresh now keeps the place, and it waits while a refuelling, a charge or the charging profiles are open.
- **A total paid no longer loses the station.** Typing **Total paid** turned a charge into a manual one. It now keeps its charging profile, and the total still decides the cost. To give an older charge its station back, open it and choose the profile; the total stays.
- **What you open comes into view.** **Charging profiles & tariffs**, **Add refuelling**, a refuelling and a charge now scroll into view when you open them. **Add location** opens the new location with its name ready to type.
- **Charging profiles on the card.** The second frame around the list is gone, and the field you type in stays active when the change is saved by itself.
- **The card no longer builds itself again when a fuel sensor drops out or returns.** That also closed an open window.

### Improvements
- **Energy, per day: what the battery got and what the charger gave.** A charge has its own box with its battery levels, its cost and duration, **Added to battery** and **From charger**. The charger always gives more than the battery keeps, and now you see both. "≈" is shown only for an estimate, not for the kWh of a receipt. The levels of the whole day are marked **Battery today**, because they are not those of the charge.
- **Charging profiles: the efficiency your own receipts show.** With three or more charges whose receipt kWh you entered, a profile offers, for example, **Use 84%**. It uses the receipts of that profile, or those of all paid profiles together while it has fewer than three, and it says which. Nothing changes until you tap it, and charges that are already done keep their cost. Charges under 5 kWh or with missing readings are left out.
- **Miles everywhere, by itself.** When the odometer of the car counts miles in Home Assistant, every distance is in miles: the card, its windows, the Control Center, trips and speeds (mph), charts, Costs (cost per mile), petrol and energy use (per 100 mi), service, settings and the texts of the notifications, in all five languages. There is nothing to switch on.
  - A sensor that already reports miles is shown as it is, never converted again. The odometer decides for everything: a range that its own sensor still reports in kilometres is converted by itself, and the limit of **Low fuel** and the full-tank range are shown and typed in miles too. What Companion stores stays in kilometres and is converted only to show it, so nothing you saved changes.
  - A car that counts miles follows the official service schedule of the United Kingdom.
  - Changing the unit of a sensor no longer changes the history: readings that only Home Assistant's own recorder kept are converted instead of left out, so the petrol estimate in **Energy → History** stays the same, also after changing back. The line under the lock no longer takes the change for a drive ("Locked after ..."), the live preview of **Card & appearance** converts the ranges like the card, and the sensor list in **Health** shows converted readings with two decimals.
  - A car that counts kilometres stays exactly as it was. To change the unit, open the odometer in Home Assistant and choose the unit there.
  - After a change of unit the charts read the older days from Companion's own archive, so kilometres and miles are never drawn together.
- **Charging curve.** The dots are gone, because a charge with many changes hid its own line. Tap or drag on the curve and the reading you point at is still marked.

## 2.1.4 — Stable

Deepal Companion 2.1.4 brings **Departure** (say once when you leave), **Map and trips**, a new look for every window, new Car View scenes with a lock light under the car, a new top view, charts you can move with one finger, and better daily petrol estimates for plug-in hybrids. After updating, restart Home Assistant and refresh the page (see **Upgrade** in the [installation guide](docs/INSTALLATION.md)).

### Improvements
- **Preconditioning works again with Deepal Alternative 1.10.0 and newer.** Since that version a temperature alone no longer turns the climate on, so **Start preconditioning**, the schedules and the cabin of a departure ended with a failure message. Companion now asks for the climate to turn on together with the temperature, also when you change the temperature on the card while the climate is off. Older versions keep working.
- **Departure.** Tell Companion once when you leave, and it prepares the car for that time: charged to your target, with the cabin at the temperature you like and, when the car has it, the driver's seat heated. Open it with the **Departure** line in the Charge plan and Climate windows, or add the **Departure** control button. Nothing is sent to the car before you press **Prepare it**.
  - The window shows when charging starts, when it is ready and when the cabin starts. The time is estimated from your own earlier charges, and it says when there is not enough time or the cable is not plugged in.
  - Your normal charge plan is put back 5 minutes after the departure, or at once when you cancel. If you change the plan yourself in the meantime, yours stays. If the normal plan already fits, nothing is changed.
  - You get a message when the cable is not plugged in, the car does not take the plan, charging does not start, or your normal plan could not be put back.
  - It works for one departure at a time; repeated departures are not part of this version.
- **Xmas mode, for the holidays.** From 1 December to 7 January the Car View has a small round button with a tree at the bottom right of the image. It turns on a winter evening with falling snow, a lit tree, snow and coloured lights on the car, and a wreath. It is off until you tap it, the choice stays on that device, and after 7 January it goes away by itself. It is not shown on photos, in the top view or while the cable is plugged in, and it stands still when your device asks for less motion.
- **Charge plan.** The end time must now be at least 30 minutes after the start time, as Deepal Alternative asks for the S05. Companion tells you before anything is sent; before, a shorter plan ended with an error. A shorter plan that the car already has can still be switched off.
- **Always one active charge plan (S05).** The car can keep an older plan on behind a new one, and then charges at both times. After you save a plan from Home Assistant, Companion reads the car's list and, once the new plan is confirmed, deletes the older plans that are still on. Plans that are off stay, and nothing is deleted after a change in the Deepal app or in the car. You get a message only if an older plan stays on. Not tried on a real car yet.
- **Health, charge plan.** The plans that the car keeps are read again about 40 seconds after a change, instead of up to 5 minutes later. This does not wake the car.
- **Charge plan window.** Opening it on the card or in the Control Center now reads the plan from the car, so a change made in the Deepal app or in the car shows within seconds instead of up to 5 minutes later. The open window also follows the car by itself; a value you changed stays as you set it, the others keep following. This only reads: nothing is sent and the car is not woken.
- **Modern Cockpit removed.** This card design can no longer be chosen. A card that used it now shows the usual layout of its profile; your other settings stay. Choose another design in **Card & appearance > Design style**.
- **Live notifications on iPhone.** A live notification for charging, climate or open doors could stay on the iPhone after it had ended, when the phone reported it late to Home Assistant. Companion now notices this and removes it, also after a restart. Android was not affected.
- **New icon.** Companion has a new icon in Home Assistant: the car inside a house.
- **New pictures in the guides.** Every picture in the README and the guides was made again from this version, now with phone screens, and there are new ones for Departure, Trips and the top view.
- **Map and trips.** A new choice for the card shows where the car is, since when, and how many trips and kilometres it did today. Turn it on in **Card & appearance > Layout > Map and trips > Display mode > Summary**; it is off until you choose it. A tap opens a window with the car on the map, directions to it, and the trips of each day with time, distance, battery and petrol. A car that does not report its position gets a week view with a bar for each day.
  - **Now and Trips** are two tabs of one window. The location button opens it at Now. A new **Trips** control button opens it at Trips, also when the map is off; it is off until you switch it on in **Card & appearance > Layout > Control buttons**.
  - **Choose dates.** The calendar is now part of the window: tap the first day and then the last day. The phone's own calendar, which filled the screen and did nothing, is gone.
  - **No more jumping.** Map and trips and Car logs keep one height when you choose another day, tab or moment.
  - **Calendar button.** The round button beside the period shows its calendar again; it was drawn empty.
  - **One name.** The feature is called **Map and trips** in all settings, buttons and windows. Searching for Location still finds it.
  - Trips are worked out from the readings Companion already keeps, so earlier trips appear too. Nothing extra is asked from the car. Figures the car did not report show a dash, and average use is marked as an estimate.
  - **Save trip lines** (administrators only, off by default) also keeps where the car drove, so each trip has its own coloured line on the map. Lines stay for 90 days, only in your Home Assistant, and **Delete saved lines** removes them all. It needs a car that reports its position.
  - This version upgrades the Companion database. An older version cannot open it, so make a backup before you update if you may want to go back.
- **A new look for the windows of the card and the Control Center.** They now share one design: the same header with icon, title and close button, one clear figure at the top, large touch areas, and new background pictures for charging, climate, schedules, battery protection, fuel, maintenance and quiet hours. In the light theme, green, yellow and red texts are darker, so they are easier to read. What your settings do has not changed.
- **New icons.** The control buttons and the information strip have new outline icons, all with the same line width. The trunk shows the rear of the car with the tailgate closed or open, the windows and the lock show their state, the charge plan has a clock with a bolt, and the steering wheel has the shape of the S05 wheel.
- **Energy period choice.** Week, Month and Custom now have the same width in the Energy window; before, Custom was squeezed. A longer word in another language gets the room it needs.
- **Location button, wrong window.** After another window had been open, the location button showed that window again (for example Departure), and its close button could stop working. It now always shows the location, and closes normally.
- **Location button, own switch.** The control button now follows its own switch in every display mode of Map and trips. Before, it showed only with **Popup**, although the switch was on. If you do not want it, turn it off in **Card & appearance > Layout > Control buttons**.
- **An acknowledged charger warning stays away.** A refresh that was already running could bring it back for a moment.
- **Window titles.** The line under a title sits close to it again in every Control Center window.
- **One alert instead of two.** "Climate left on" is now part of **Comfort functions left on**: it also tells you when the climate stays on in a locked, parked car. A remote start does not send it, because climate counts only after 20 minutes without a break. Your saved alerts are updated by themselves.
- **Car logs: one day at a glance.** The long list is now a board that opens at **Today**: one row for each part of the car (unlocked, doors, windows, trunk, driving, charging, warnings), the day from left to right, and how often at the right.
  - Tap or slide to a time and the card below says what happened there, for how long and how often. **Every change with its time** opens the exact list.
  - Arrows and a calendar go to another day. Something that stayed open over midnight is drawn from the start of the day.
  - One line on top says how the car is now, and driving has its own purple. The window keeps one height. The windows row shows a car window instead of the window of a house.
  - Restart Home Assistant after the update, so that the state at midnight is known.
- **Light themes.** The pictures behind the windows keep their own colours, very faint, so the text stays easy to read. Switches have a white knob on a deeper track in your theme colour, instead of a black one. Dark themes look as before.
  - **Charge target, Charge plan, Battery protection and Quiet hours** show a ring. A charge target that is not set now says **None** everywhere instead of **Off**. The Charge plan and Quiet hours rings are a 24-hour clock with the number of hours in the middle.
  - **Charger setup** is now three steps: choose the charger, how charging stops, and the mode. One step is open at a time and a finished step says what you chose.
  - **Charging profiles & tariffs**: one line for each place with its price. A place without a price shows **Set price**.
  - **Energy** and **Fuel & refuelling** start with the figure that matters (total expenses, or how full the tank is), and items without a price can be tapped.
  - **Preconditioning, Comfort defaults and the schedule editor** use the same temperature ring with − and + buttons and the same quick choices.
  - **Alert Center**: rules are grouped and folded by category, and **Delivery** lists your phones, with a clear mark for a phone that Home Assistant no longer has.
  - **Health** shows the overall result first, then each area. **Data management** has one line for each action.
  - **Notifications** on the card: grouped by day. Identical notifications are folded into one line, a tap opens the details, and a refuelling without a price can be priced from there.
  - **Maintenance**: one ring for the days and one for the kilometres left, each with its own colour. The service groups start closed, in the card's window and on the Maintenance page of the Control Center; the ones you open stay open while the page updates. The card's window scrolls as a whole when you open one.
  - **Statistics**: the current value and the period stay in place while the chart loads, with a clear message when there are no readings yet or loading fails.
- **One line in every language.** Buttons, tabs, states and the links under a tile no longer continue on a second line or lose their last letters in Greek, German, Spanish or Italian. A word that the icon or the title already says is left out: Preconditioning shows **64%** next to the battery icon, and the links under Charging sessions, Quick alerts and Maintenance say **See all** and **Details**. Headings and labels are no longer turned into capitals, which put accents on Greek capital letters. Long words are no longer broken in the middle, and on a laptop the Preconditioning tile of the Overview is wider.
- **The Energy window now opens on Today.** It shows the battery and range now, about how many days of your usual driving the battery covers, when a running charge will finish, charges and refuellings that still need a price (tap one of your charging profiles to price a charge), this month's cost and the last 7 days.
- **Energy** is now **History**: the figures of the period first, then each day and the charging sessions. The battery and petrol chart and **How it is calculated** are folded at the end. New figures: average consumption and, on plug-in hybrids, petrol used.
- **One period everywhere.** The Energy window and the Control Center offer **Week**, **Month** and **Custom**. Weeks and months are now calendar weeks and months instead of the last 7 or 30 days; **Last 30 days** is a button inside **Custom**. History and Costs share the same choice.
- **Costs**: tap any charge or refuelling to change its price. **Charging profiles & tariffs** opens there, without moving you to another tab.
- **Control Center, Energy**: Combined shows distance, cost per km and average fuel use under the totals, Charging shows the distance, and free charging is listed once. **Deleted charges** moved into **More**.
- Car View, top view: the car now stands on a road seen from above, by day or by night following the sun. At night the road shows only the lights that are on in the car; a car that does not report its lights keeps a lit road. The road shows while the car is on; a parked car stands in a marked parking bay.
- Car View: the time-of-day backgrounds (morning, noon, evening, night) are new pictures of a modern glass building with a white circle on the floor for the car, in place of the drawn skies. The circle under the car lights up in your theme colour (green by default) when the car is locked and orange when it is unlocked, like a light strip set into the floor, with a soft glow that fades over the ground. The background follows the car and **Image zoom**, so the circle stays around the wheels on the card and on the full page. The unlocked status, lock button, door handles and message use the same orange.
- Car View, top view: every light the car reports is now drawn: position lamps, tail lights, headlights, turn signals with the mirrors, hazard lights and the rear fog lamp. With a door or the tailgate open, its lights move with it.
- Car View, top view: an open window now shows how far it is open, instead of always looking fully open.
- Car View, 3/4 view: the headlights now light the floor in front of the car, stronger with the high beam, and the tail lights give a soft red glow behind it. The white haze over the front bumper is gone.
- Car View, 3/4 view: a short welcome light plays once when the car is unlocked. It does not play when you open the page, or when your device asks for less motion.
- Car View: all turn signal lamps have the same amber, and the white line at the far front corner goes off while the signal on that side flashes, as on the near side.
- Car View: in the top view, a plugged-in car shows a wall charger and cable going into the charging port; unplugging removes them. The top view appears only when you choose it. On the dedicated full page the floor and road are centred under the car. While charging, the cable in the top view shows the cable flow effect, when that effect is chosen. The 3/4 view keeps your chosen background.
- Redesigned the information strip at the bottom of the card, where you can also add your own devices. Each item has its icon in a small frame, the value next to it with a smaller unit, and the name underneath. An item takes only the width its words need. When everything fits, all items are shown whole; when you add more, the next one shows at the edge and that side fades, so you can see there is more. Swipe, drag with the mouse, use a trackpad or the arrow keys to move along it. A very long name glides slowly sideways and rests at both ends (it stays still with reduced motion, and the full name is always in the tooltip). Values, units, actions and settings are unchanged.
- Charts: after zooming, move through the history with one finger on a touchscreen or by holding the left mouse button and dragging on a desktop. Two fingers still pinch to zoom, normal vertical scrolling and the surrounding popup keep working while zoomed, Ctrl + scroll (⌘ + scroll) zooms around the pointer, a horizontal trackpad swipe moves a zoomed chart, and Shift + Left/Right Arrow pan a focused zoomed chart. This works on Battery & Petrol History, the live and saved charging curves and the Costs daily chart. The hint now reads **Pinch to zoom · Drag to move** (desktop: **Ctrl/⌘ + scroll to zoom · Drag to move**).
- Charging curve: the line still follows every reading, but dots appear only at the start, the end and real changes of 1 A or more, so small wobbles no longer fill the line with dots. While the current is steady the scale fits the charging range (for example 44 to 46 A) so small changes can be seen; a stop brings back the scale from 0. The reading shown when you tap the chart now sits in the empty space above the chart, left of the zoom hint, and no longer covers the line.
- Car View charging scene: the cable glow and the light that travels along the cable are now twice as thick, so they are easy to see on a phone.
- Plug-in hybrids: daily petrol use in the Energy history and **Per day** table is now estimated from vehicle range and fuel readings, so a day with several trips no longer gets one large litre step. The line uses **≈**, an open estimate is marked **Awaiting fuel reading**, and earlier estimates are adjusted automatically when a new fuel measurement arrives. Fuel that cannot be assigned to a day is shown as **Unallocated fuel** under the table, and a note appears when some estimates are incomplete. Without fuel-range history, the table keeps the quantity-based daily figures. The **How it is calculated** note explains the estimate.
- Energy chart: a trip that used any petrol is now labelled **Driving · Petrol**, because it may have been partly electric.
- Energy tile: the charge-time line no longer touches the gauge on narrow tiles when the time has a long hour.
- Energy tile, **Half gauge**: your charge target is now marked on the gauge, as on the ring.
- Climate and Energy tiles: a new pair of designs in **Card & appearance**. Your tiles stay as they are until you choose another design.
  - **Temperature ring** (Controls → Climate tile): the inside temperature on a ring from cool to warm, with the on/off button in its middle. While the climate is on, the ring shows the way to the target, with a mark at the target.
  - **Two rings** (Charging → Energy tile): one whole ring for the battery and one for petrol, each with its range below. An electric car has one large ring. While charging, the part still to be filled moves, up to your charge target.
  - You can combine each of them with the older designs. The choices of the Climate tile now have small pictures, like those of the Energy tile.
- Climate tile, **Target with − / +**: shows which seats and whether the steering wheel are being heated or ventilated, as the large circle does. Tap the symbols to open Seats.
- Climate and Energy tiles: the small round buttons are easier to hit with a finger.
- For developers: the project's own checks run faster, also confirm the question before a vehicle command and the administrator-only settings, and no longer depend on the time of day. Nothing changes in Home Assistant.

### Bug Fixes
- **Charge plan changed in the car while you edit it.** If the plan changes in the car while its window is open here, **Save** no longer sends the older times. The window shows the new plan, says so, and asks you to press **Save** again.
- **Database that cannot be opened.** When the Companion database is damaged, locked by another program or made by a newer version, Home Assistant now says what is wrong under **Settings → Repairs**. Nothing is written to it, and a short lock is tried again by itself.
- **Recent activity shows the day.** An entry from another day now says **Yesterday** or its date under the time; before, it showed only the time and looked like today.
- **Error messages in the Control Center can be closed.** An error message stays until you have read it, and it now has a close button; before, it stayed on the screen with no way to close it.
- **Undo for Quick alerts.** After you turn an alert on or off in the Control Center, the message offers **Undo** for 8 seconds.
- **First day of the week.** Energy, Trips and the charts begin the week on the day set in your Home Assistant profile.
- **Fahrenheit.** The colours of the climate tile and the temperature wheel are right in °F, and preconditioning no longer writes °C values next to °F.
- **Miles.** The range bar, its description and the range in the Energy window no longer say km in a home that uses miles.
- **Car View, top view:** the short welcome light also plays when you look at the car from above.
- **Portable charger.** When it is not plugged in, Health says **Not connected** in a quiet colour instead of a warning.
- **Clearer texts.** The card says **All closed**, the Energy filter says **All profiles**, maintenance rows say **Recommended change**, and the last English labels in Charges are translated.
- **Narrow phones.** The quick buttons of Settings and long technical names in Health no longer break in the middle of a word, and the card's messages no longer cover the lock line.
- **Lights in the car picture.** The parking lights and the headlights go out when the last report of the car is older than ten minutes or the connection is lost, as the turn signals already did.
- **Short connection breaks.** The card says **Offline** instead of asking you to check the prefix. "Vehicle not found" is now only for a prefix that has no entities.
- **Miles and Fahrenheit.** Every design of the energy and climate tiles, the total range and the temperature wheel write the unit of your Home Assistant. Some wrote km and °C for everyone.
- **Quick preconditioning** says why the last start or stop did not work.
- **Easier to press and read on a phone.** Larger touch areas for the header buttons, the tabs and the day bars of Trips. Long words under the control buttons are no longer cut on narrow phones; in Spanish two of them are now shorter words.
- **Greek, Spanish and Italian texts.** Greek speaks to you in one way everywhere and always writes "service". "Battery History" is translated in every language.
- **Message after opening the windows or the trunk.** The card sometimes said **Something was left open** right after you opened the windows or the trunk with its own button. It now says **Windows opened** or **Trunk opened**. A door, window or trunk that someone else opens is still told as before.
- **Unsaved changes stay.** In the Control Center a swipe down, a new language or opening the same page again no longer closes a window with changes you have not saved.
- **Messages on the card.** For 8 seconds after you pressed any button, a door left open or a car unlocked by someone else was not told. Now only the change you asked for yourself is left out. A press that the car refused no longer hides a later opening.
- **Several cards on one page.** A key pressed in one card no longer also works in another.
- **Charger limit.** If you cancel, change the limit or restart Home Assistant while Companion waits for the charger, the old command is no longer sent afterwards. When **Charge anyway** fails, the card now says so.
- **Refuelling cost.** A total typed with a thousands separator, such as **15.000**, is saved as fifteen thousand and not as 15. The price per litre shows its currency, and the fuel level before and after follows your number format.
- **Costs and Energy say when something could not be read.** Missing charges, refuellings or fuel history looked like none at all; now a line says which part is missing.
- **Editing a charge** is only shown to administrators, because only they can save it.
- **Health times** follow the date and time format of the person who looks at them.
- **Narrow phones.** Texts that were cut on a 320-pixel screen now fit, and the Alert Center editor no longer grows wider than the screen.
- **Greek** texts now speak to you in the same way everywhere.
- **Charge plan shorter than 30 minutes.** **Save** was off without a reason. The window now says why under the times, on the card and in the Control Center, and the ring no longer says **every day** for hours that cannot be saved.
- **Range window.** When Home Assistant cannot load the history, the window now says so instead of **No readings yet**. If only the chart is missing, the other figures stay.
- **Health.** The petrol range sensor is shown as **Fuel range** and no longer by its internal name.
- **Climate temperature.** The large temperature and the wheel now follow the number format of Home Assistant, for example 22,0.
- **Greek and Italian.** The number of active rules now has the right ending.
- **Renamed sensors keep their history.** After a sensor was renamed in Home Assistant, the distance and **cost per km** of older periods could be wrong or missing. Companion now recognises each sensor by its fixed key, in every language, and reads the readings under the old and the new name together: distances, cost per km, trips, the Energy window, the fuel average and charging curves.
- **Cost per km**: the distance of a period also uses Home Assistant's own long-term statistics, so it is right for the time before Companion began to record it.
- Charging profiles follow their charger meter when it is renamed. Past charges keep their price.
- Charger meter: the last reading of a charge could rarely be left out of its energy.
- The fuel average is now right when the odometer counts in miles.
- Removing readings from a charging curve now also works for charges recorded under an older sensor name.
- Control Center, Recent activity: on narrow phones a long time no longer breaks a word of the text next to it.
- Control Center: a few long labels in German, Greek, Spanish and Italian have a little more room on very narrow phones and on small computer screens, so they are not cut on devices that draw letters slightly wider.
- Car View: all turn signal lamps now blink together, also when the hazard lights start with one side or a front door opens, and the last blink is no longer cut short.
- Car View: a turn signal no longer keeps blinking for hours because the last report is old. It stops when the car has not reported for 10 minutes or the connection is lost.
- Car View: open windows no longer close by themselves in the picture when the connection drops.
- Car View, top view: the light in front of the car now also shows when the car reports only the high beam.
- Car View: with reduced motion on your device, the headlight line no longer blinks with the turn signal.
- Climate tile on narrow phones: the power button no longer covers the temperature, and the tile no longer grows when seat or steering wheel heating starts. The arc that shows a command is waiting is now fully visible.
- Energy tile on narrow phones: the title no longer slides under the buttons and the ranges are no longer cut, also while charging. The small texts of the **Liquid** style are larger.
- Energy tile: a missing or empty battery or petrol value no longer leaves a coloured dot, and in the light theme the petrol percentage and the target temperature are easier to read.
- **Per day** table: short trips no longer show misleading averages. A day under 5 km shows only its total kWh, and petrol is shown in litres. Under the table, **≈ x L/100 km (average)** is now the petrol used in the period you are viewing divided by all its kilometres, for periods over 50 km.
- Plug-in hybrids: the Energy page downloads much less. The daily petrol estimate was also downloading weeks of charging-current history that it never used.
- The Energy page opens much faster on phones. Working out which day each reading belongs to took most of the time.
- Control Center, Energy: tapping **Total expenses** now keeps the period of the tile, the window title follows the tab you choose, the Combined chart sits below its totals, and refuellings use their own currency and the fuel colour.
- Costs: a price you are typing for a refuelling is no longer lost when you tap another row; the editor stays open and asks you to save or close it first.
- Today: **Show more in Costs** opens the last 30 days, so every item it counted is in the list. **Fuel history** on the card opens the period that contains the detected refuelling.
- Energy window: the **Week**, **Month** and **Custom** buttons no longer stick out of their frame on tablets and computers in German, Greek, Italian and Spanish.
- Costs on a phone: the label of an item without a price is now under its text, so the date stays on one line and no text is cut. The note under an open refuelling is shown in full too.
- Today on a narrow phone: battery, petrol and the two ranges are shown two by two.
- German, Greek and Italian: tyre pressures now show the unit **bar** everywhere, instead of the word for a bar-shaped control.
- Charging Sessions: the totals are no longer shown twice. The cards show the selected period; the all-time energy and cost are on one line below them and appear only when they differ from the period. The line under the chart no longer repeats the cost.
- Climate: the 24° quick choice is now called **Warm**, the same as in Preconditioning.
- Greek: minutes, hours and kilometres are written the same way in every window (**λεπ.**, **ώ.**, **km**), and the length of a charge in Charging Sessions is now translated in every language.
- Today: four weeks of history are no longer downloaded again every two minutes while the car is parked. A drive or a fuel change still updates the page at its next refresh.
- Energy window: the loading sign is now shown over the figures being replaced, and a saved period is no longer lost when you change tab quickly.
- Fixed fuel history warnings appearing for periods unaffected by missing sensor data. When an estimate has only reached its limit until the next fuel reading, the note now says **Some fuel estimates are awaiting updated fuel readings**.
- Plug-in hybrids: petrol used after refuelling during a drive is now counted on its day instead of staying **Unallocated**, and a range update that arrives within a few seconds after its fuel reading now counts with that reading.
- Charging view: the studio background no longer ends in a hard edge above the bottom of the card; it now fades into it.
- Clarified charging session editor labels to better reflect profile, energy and cost corrections.
- Charging session editor: the profile dropdown, its error message, the removed-profile note, the list filter, the table column, the session details and the charging profile picker on the card now all say **charging profile**. A saved change says **Charging session updated.** and a failed one **Failed to save changes.**; the old "Account" messages are gone because charges are stored by Home Assistant, not in a user account.
- Charging curve: a zoomed view kept from an earlier charge no longer leaves the plot empty when a new charge replaces the data; the whole new charge is shown again.

## 2.1.3 — Stable

Deepal Companion 2.1.3 adds Intelligent Climate schedules, a new Maintenance timeline, a charging scene in Car View and a search that finds every setting. It also makes dates, times and numbers follow your Home Assistant preferences everywhere, and tidies popups, charts and charging history. After updating, restart Home Assistant and refresh the page (see **Upgrade** in the [installation guide](docs/INSTALLATION.md)).

### New Features

- **Intelligent Climate for schedules.** A schedule can now warm or cool the car **only when it is needed**. Turn on **Intelligent Climate** in the schedule editor, set a **Cabin target**, and drag the two handles of the **Activation temperature** range: below the lower handle the cabin is warmed, above the upper handle it is cooled, and between them (including the two handle values) the schedule skips. The decision uses the **cabin** temperature, not the outside temperature. Companion uses recent car data when it has it, asks the car for one refresh when it does not, allows a short time for the new readings to arrive and skips the schedule if no suitable reading comes in time. A skipped schedule is never run later. Battery protection applies as before. See the [Preconditioning guide](docs/PRECONDITIONING.md).
- **Service timeline in Maintenance.** The card and the Control Center show the next service, its status, and the time and distance left. Below it, services that fall due together are grouped (for example “20,000 km service · 17 items”); the nearest group is open and later ones are closed.
- **A charging scene in Car View.** While the charger is connected, the 3/4 view shows the car plugged into a wall charger. Three effects in your theme colour (**Cable flow**, **Light pulse** and **Light sweep**) are chosen under **Card & appearance → Charging → Charging effect**.
- **Four new ways to show charging on the card:** **Above**, **Beside**, **Split** and **Icons**. They show the charging information only, and say when charging is paused, complete or waiting for the Charge plan. **Split** is the default; a style you had saved moves to the closest new one.
- **Settings search finds every setting.** The search now covers every window, tab, section and setting, in all five languages. Results show their path, open the right place, scroll to the setting and highlight it. Searching **Location** now finds Vehicle location; searching **charge limit** still finds the Charge target.
- **More preview states in the Appearance Studio:** Unlocked, Windows open, Climate heating, Low battery, Offline and Service overdue. They only change the preview; nothing is sent to the car and nothing is saved.
- **A Sparkles icon marks Intelligent schedules** in the schedule lists. It describes the setting, not whether the climate is running.

### Improvements

- **Dates, times and numbers follow Home Assistant everywhere.** The card, Control Center, Energy and Costs, Maintenance, Alert Center, Car Log and the charging curve use your Home Assistant date format, 12- or 24-hour time, number format, language and time-zone preference. These preferences are independent: an English page can show `29,8 kWh` and `1.234,50 €` if your number format asks for it. Prices keep their precision, an unknown currency keeps its code, and a missing value is never shown as zero. Only what you see changes, never what is saved.
- **Consistent popups.** Energy, Costs, Diagnostics and Control Center windows share one outer margin and open, move and close like the vehicle card's popups. Escape, a tap outside and a flick close only the top window; the X closes all of them. A confirmation before a command starts on **Cancel**, and tells you when it has expired and nothing was sent.
- **Card margins and Popup margins start at None** for new cards and new display profiles. They are two independent settings, and any choice you have already saved (Normal, Half or None) stays as it is. **Popup margins** now also applies to Control Center windows on a phone.
- **One chart style.** The Energy history, charging curve, statistics, charging dashboard, Control Center Energy charts and the Costs timeline share the same line weight, grid, labels and tooltips, with stronger contrast in light themes.
- **A new Maintenance design.** The old grid of six boxes and the long repeated list are replaced by the summary and the Service timeline. Reminders, intervals, **Record Service** and the history are unchanged.
- **Costs are calculated in one place.** The total, the electricity and fuel parts and the cost per kilometre come from Companion's backend, which also reads the distance (miles are converted first). An unknown or incomplete total is shown as unknown, never as 0.
- **Clearer charging words.** **Charge target** is the battery level you want, **Charger limit** stops your own charger, and **Charge plan** is the schedule sent to the car. The old “Charge limit” row is now **Charge target** everywhere, in all five languages. When the target is **Off**, the slider rests on its own Off stop and no longer looks like 50 %. Steps are 5 % up to 95 %, then 1 % from 96 to 100 %, and a stored 45, 77 or 91 % still works.
- **Charging that happened while the car was silent is recorded.** If the car stops reporting for hours and comes back with a higher battery level, the charge is saved as one session with the level it gained and a data gap, instead of being cut short. Only the time actually seen charging counts as charging time. The charging curve draws the silent stretch as **Missing car data**, uses fewer dots and no longer redraws when only the last-updated time changes.
- **Vehicle location.** The map shows a small top view of the car in your paint colour, pointing the way it drives (at Home with a red mark when there is no position). **Hide when the location is unavailable** is now off by default for new setups; a saved choice stays. Settings lists **Vehicle location** with a shortcut, the map is called **Location map**, and **Enable Vehicle location** and the **Location section** on the card are two separate switches. The black car's glass roof has a softer reflection, and the map and vehicle-view buttons are clearer.
- **Settings and notifications are easier to reach.** Searching finds Notification rules, Recipients, Live notifications, Quiet hours and Quick alerts and opens the right tab. Non-administrators see **Card & appearance** as read-only, with a note, instead of switches that cannot save.
- **Updates load the new files.** At every start Home Assistant brings Companion's own dashboard resource to the installed version, so an old address cannot keep an old card running. A page that is already open keeps its old files until you reload it.
- **Health shows more.** Changes to the Charge plan start and end time appear in the plan activity, and notification activity icons show their status colour again.
- **Greek and Italian text clears the energy gauge** on narrower cards.

### Bug Fixes

- **Plug-in hybrid fuel readings outside a drive are no longer lost.** A fuel-volume drop recorded while the car is parked stays in the history as unallocated fuel instead of disappearing, and the Fuel Range sensor is archived for plug-in hybrids so long-range estimates keep their history. Electric cars are unchanged.
- **No second “Charging complete” after a reload.** When Deepal Alternative reloads, or the car's sensors are briefly unavailable and return with the same values, alerts no longer treat that as new. A real change while the sensors were unavailable, such as a charge that finished meanwhile, is still reported.
- **Energy charts count each reading once.** Combining Home Assistant's history with Companion's archive no longer lists the same reading twice, so a single faulty reading cannot inflate the battery or fuel used per day. Totals on clean data are unchanged.
- **Charge plan with Until full.** **Save plan** no longer fails with “Choose a start and end time” when the car already has Until full on. An Until full plan is saved with only a start time, switching it off no longer turns it back on, and the Control Center can save it too. This has not been confirmed on a real car.
- **Car Log counts match what is shown.** The tiles, the range summary and each day's header count grouped entries the same way, so a locked-and-closed pair counts once.
- **The empty Fuel history message follows the period.** It says **No refuelling in this period** instead of naming a month that may not be the selected range.
- **The tablet card no longer overlaps at medium widths.** Below a card width of 920 px the card uses the single-column layout, so the vehicle details and the controls do not run into each other. Wider cards keep the two-column layout.
- **On an iPhone the keyboard no longer covers the field you are typing in,** in every editor.
- **The Costs tab keeps its Monthly / Custom choice in view** when you scroll, and the fuel icons in the Refuellings list are readable on dark surfaces again.
- **Opening the Energy history no longer changes the Overview.** The Overview keeps its own period and figures.
- **Maintenance:** the card's Maintenance window always shows maintenance, and the card tells you about every item that becomes due soon, also when the next service already had that status.

### Compatibility and Localization

- Companion follows the effective Home Assistant date format, time format, number format, language and time zone for everything it draws. They are independent of each other.
- The labels of the new features are translated into German, Greek, Spanish and Italian.
- Requirements are unchanged: Home Assistant 2026.7.0 or newer and Deepal Alternative v1.9.0 or newer.

### Known Limitations

- The browser's own date and time pickers may show dates and times in the browser's or the operating system's format instead of your Home Assistant format. The value you pick is saved and scheduled correctly.
- Notification and activity texts that Companion builds on the server use plain numbers: Home Assistant offers no number-format preference for each recipient there.
- Intelligent Climate cannot see which values a car report contains. The 15-second wait after the first newer report is based on recorded reports, not on a signal from the car, and an unchanged temperature or battery level is accepted. If no suitable reading arrives within 45 seconds, the schedule is skipped.
- The Until full plan and the S05 EV start-only plan have not been confirmed on a real car.

## 2.1.2 — Stable

### New Features

- **One Energy and Costs window.** The battery tile's popup is now one workspace with an **Energy** tab and a **Costs** tab. Energy reads the car status, the history, Battery & petrol history, daily activity and charging sessions; Costs keeps the month total, the electricity and fuel split, the chart and the transactions. On a desktop the window opens wider and uses two columns; on a phone the order never changes.
- **Your own dates, in five places.** **Custom** opens one calendar in Energy Insights, the Energy history, the Energy tab, the Costs tab and the All sessions statistics: two dates, the number of selected days, Cancel and Apply. The chosen range is remembered per person, per car and per place.
- **Arrange your Overview.** Drag a widget by its corner handle, then Save, Cancel or Reset to default. The phone order and the wide-screen order are kept apart, and the keyboard works too.
- **Vehicle location.** The car's position on Home Assistant's own map: embedded on the Overview, expandable, as a popup button or inside the vehicle image. Home zones come from Home Assistant. No API key, no address lookup and no outside service.
- **A Preconditioning widget that tells the truth.** Header with the schedule switch and the car's own state, one **Next run** line, each schedule on its own surface, **Battery protection** with the configured limit, and one footer row with the schedule count and the **Schedules** link.
- **Battery & petrol history and charging sessions** in the Energy window, including the saved charging curve of a session.

### Improvements

- **Energy and Costs, section by section:** a compact vehicle status, the same labels in the popup and the Control Center, sticky tabs, stable popup geometry, and the charging profiles editor returning to the tab it was opened from.
- **Labels that say what is measured:** energy added to the battery and energy delivered by the charger are different figures and now carry different words, and a missing price is never shown as zero.
- **Charge plan:** the S05 EV can save a plan with only a start time, the fixed window is 5 to 1435 minutes (23 h 55 min), and a plan saved in the app can always be switched off.
- **Charger limit:** Off, or 50–100 % in steps of 5, with 100 % meaning full. A stored 45, 77 or 97 % from an older version keeps working and is shown as a legacy target until you choose a new value. The slider, the presets and the saved values now accept exactly the same range.
- **Capability consistency:** one backend answer for the vehicle type, the configured type and the fuel readings, shared by the card, settings, refuelling, energy and the battery history. A fuel sensor that is briefly unavailable no longer turns a plug-in hybrid into an electric car.
- **One design source:** every colour comes from one token file, and the shared switch and segmented control reach at least 3:1 contrast in both themes with all nine accents.
- **The same small square for the small buttons:** the applied-range pencil and the period arrows are both 34 × 34 with an 18 px icon, and every icon in the Control Center sits in the centre of its button.
- **A phone header that fits:** with two cars the Overview header wraps instead of running off the screen, the vehicle selector shrinks, and every icon keeps its size from 320 px up.
- **One scroll position:** a switch on the Overview rebuilds only its own widget, and a background refresh keeps the widget you are reading where it is.

### Bug Fixes

- **A compact date editor on a phone:** the two date fields no longer overlap and the editor no longer grows taller than the window. From and To, an accent check and a neutral cross sit in one row, with the day count and the year below.
- **A calendar and a preset:** switching to a preset and back to **Custom** gives back the last applied dates instead of an empty calendar, and a saved choice that arrives late never replaces the one you made.
- **Charging Sessions on a phone:** the period selector is one full-width row of three equal segments, one day count, and exactly one state below it (the arrows, the open editor or the applied range).
- **Charging Sessions calendar layout:** the editor and the applied range are full-width rows of their own, so the calendar is never squeezed beside the segmented control.
- **Popups open and close as one motion** and never press the control behind them.
- **The map comes back when it starts late:** the card retries, waits longer for a slow Home Assistant map module, and no longer remembers a missing loader for the session.
- **The map on the vehicle image is readable:** the dark edges step aside in map view and the map buttons stay clear.
- **Mixed currencies are never added:** the combined total is unavailable rather than a cross-currency sum, and a free period shows a short summary instead of an empty chart.
- **Storage and startup:** a damaged settings row loads with defaults and keeps the raw value, a failed archive read no longer stops the summary sensors, and the vehicle capability no longer fails before the entity registry is ready.
- **The charge capture rows show their accent again:** the price and its icon used a colour variable that nothing defined, so the browser dropped it. They now follow your accent in both themes.
- **A stale frontend after an update:** the loader, the two panels and the Lovelace resource now carry the frontend revision in their address, so a revision change inside one version always reaches the browser.

### Performance

- **The charging summary is calculated in the archive:** about 1.8 s and 88 MB became about 92 ms and 5 KB at 100,000 synthetic sessions, with the same result.
- **Long ranges stay small:** a 366-day custom range draws at most 62 chart columns instead of hundreds, and every total is summed from those columns.
- **Repeat visits are faster:** the interface files are cached for 31 days, every address carries the version and revision, and Home Assistant serves the precompressed `.gz` copy with gzip.
- **A smaller stylesheet:** the Integration page no longer loads the rules of pages that the Control Center replaced. The stylesheet went from 72.2 KB to 58.6 KB (14.2 KB to 12.2 KB compressed), and the card bundle is about 1 KB smaller. Nothing that is drawn changes.

### Compatibility

- **Your saved data survives the update:** vehicle configuration, charge targets (including legacy values), charge plans, sessions, battery and petrol history, expenses, maintenance history, notification rules, preconditioning schedules, appearance profiles and dashboard layouts are read from the same storage. 2.1.0 and later share one database format; 2.0.0 cannot open it, so a backup taken before the update is the way back.
- **One calendar limit:** a custom range covers at most 366 days, in one place (`date_range.py` and the shared calendar). A longer range is refused with a plain message, and a range of 366 days stays valid across a clock change.
- **Software:** Home Assistant 2026.7.0 or newer and Deepal Alternative v1.9.0 or newer. The drag engine is SortableJS 1.15.7 (MIT), bundled and loaded only when customization opens: no CDN, no framework and no new Python dependency.
- **Home Assistant 2027.9:** the charger's device matching reads a child device's maker and model from its parent, so the arriving deprecation finds nothing to warn about.

## 2.1.1 — Stable

### Fixes

**Charge plan**
- On the S05 EV a charge plan can now be saved with only a start time. Leave **End** empty and the car charges from the start time until it is done, as in the car and the Deepal app. The S05 PHEV keeps its **Until full** button. Not yet confirmed on a real S05 EV.

**Charger limit**
- Home Assistant no longer logs a warning that the Charger limit reads a field which stops working in 2027.9. For a charger that is a child device, its maker and model are now taken from its parent device.

Restart Home Assistant after the update, then refresh the browser (Ctrl+F5) or clear the app cache.

## 2.1.0 — Stable

The biggest update since 2.0.0. The separate Companion pages are now one application, the **Control Center**, and it comes with a full **Maintenance** schedule, a **Charger limit** that can stop your own charger, and refuelling and cost tracking for plug-in hybrids.

> **Before you update:** this version upgrades your saved data to a new database format that 2.0.0 cannot open. Make a backup first. Restart Home Assistant after the update, then refresh the browser (Ctrl+F5) or clear the app cache.

### What's New

**Number chips**
- Your own chips for `number` and `input_number` entities can now set a value: tap the chip and pick it (**Choose value**, the default for new number chips). An optional **Allowed values** list per chip limits the choice (for example 6, 8, 10, 13, 16, 32); without it the entity's minimum, maximum and step are used. Long press still opens More info.

**Control Center**
- One application with three destinations: **Overview**, **Settings** and **Health**.
- The **Overview** shows costs and energy for the period, the next service, Energy Insights, preconditioning, the charging target and Charge plan, charging sessions, quick alerts, recent car activity, maintenance and upcoming actions. A "Needs attention" notice points out problems.
- Tapping a widget opens its editor, so each setting has one place.
- **Card & appearance** is now a studio: edit your card beside a live preview that never sends a command to the car. Profiles can be switched, renamed, duplicated, created and deleted there.
- **Comfort defaults:** set the default temperature, duration, seats and steering wheel for preconditioning.

**Energy, fuel and costs**
- **Energy** has Combined, Charging and Fuel views by week, month or the last 30 days (an electric car shows Charging). Pick a day to see its summary and sessions, compare with the previous period, or switch to a table.
- Charts can show quantity or cost. Litres and kWh are never added together, and a missing price is never shown as zero.
- **Per day cards** show distance, consumption, charged energy, battery start and end, trips, driving time, charging time and cost, and can be sorted.
- **Costs view:** one month at a time, split into Electricity and Fuel, with cost per km when every charge and refuelling of the month is priced.
- **Refuelling detection (plug-in hybrid):** petrol fill-ups are noticed even with the dashboard closed. Enter the litres and total paid, or add, correct, dismiss, delete and undo entries yourself. Fill-ups from the last 12 months are found once. Fuel used and average consumption are shown too.
- **Charging Sessions:** one workspace with all-time totals, location filter, sorting, cards or table, editing and the saved charging curves. Cost totals are calculated by Companion in Home Assistant.
- **Apply to past charges:** after changing a charging profile's price or Free setting, apply it to earlier charges from a date you choose.
- **Battery & petrol history:** battery and petrol level over time with the lowest, highest and latest readings and what the car was doing.
- **Range window:** tap the range on the card to see your real range on a full battery, based on your own driving.

**Charger limit**
- Stops your own charger when the car reaches the target you set (presets 70, 80 and 90%, or a slider from 50 to 99%). **Dry run** shows what it would do without touching the charger.
- Works with a switch or lock, and with Feyree (Tuya Local) wallboxes that take Start and Stop commands. Companion suggests the controls and sensors for your charger.
- **Test stop** checks that your charger really stops and starts again. A failed stop tells you why, in Health and on your phone.
- Charging alerts stay quiet while the limit holds the charger on purpose, and "Charge limit reached" follows your target.

**Maintenance**
- A service schedule for the Deepal S05 (electric and plug-in hybrid), based on the manuals and calculated from the odometer.
- Record services, keep a history with workshop, cost and notes, and see what is due next. Normal and, for the plug-in hybrid, severe driving conditions are supported. A new **Drivetrain** setting covers AWD items.
- An optional **Next Service** tile on the card shows the remaining distance and days in a compact form and turns amber or red as a service approaches.
- **Service reminders** on your phone, a chosen number of days or kilometres ahead, when due and when overdue.

**Preconditioning and comfort**
- Set seat heating or ventilation and the steering wheel in schedules and when you start preconditioning. What a session switched on is switched off when it ends.
- Small chips on the Temperature tile show active seat and steering-wheel heating.

**Card and car view**
- A third Energy tile style, **Liquid**: a round battery reservoir at the right edge of the tile, with liquid that moves while charging.
- The **Liquid** Energy gauge sits about 10 px higher and further left, so more of it shows.
- The Energy tile marks your charge limit with a short mark on **Ring** and a faint layer of liquid on **Liquid**: coloured while the Charger limit is on (blue on Ring), grey while it is off, and none at 100 %. The liquid fills the visible part of the ring, so a low battery is clearly visible.
- While charging, tap the location row under the charging curve to change the location.
- A **Black** car colour, a choice of which side of the car faces you, and a redrawn **Tyres** view with a value beside each wheel.
- A separate **Status** tile, and more icons for your own sensors (car, charger, switch, socket, garage door, power).

**Documentation**
- New 2.1 feature pictures in the README, made by a reusable generator in `docs/showcase`.

### Improvements

**Alerts and notifications**
- The **Alert Center** is rebuilt with rules by category, a focused editor per alert, an icon search and buttons that insert live values into your message.
- Duplicate custom alerts, add up to eight conditions to a rule, send a test and ask why an alert is not sending.
- A recommended setup for new users, and Basic, Recommended and All quick setups that keep your wording and phones.
- Redesigned **Quiet hours** with a timeline of the quiet period.
- The Live climate notification can wait until the car is parked.

**Charge plan**
- The vehicle card and Control Center show the same plan, including "from 23:00 until full", and Health tells you when the car's plan differs from what you asked for.

**Car logs and Health**
- Car logs are grouped into collapsible days and load older entries on demand.
- Health has clearer reports, a Sensors view of every car entity, and a Maintenance check. Old one-off warnings can be dismissed, and a missing check says "Not checked".

**Usability, performance and language**
- Works from small phones to wide desktop screens, with better contrast in light and dark themes and larger touch controls.
- Pop-up windows can be dragged down or closed by tapping outside.
- Long history charts use much less memory and no longer hold up recording.
- Saving card settings is faster. Card settings are reorganised into Layout, Appearance, Controls, Charging, Vehicle and Advanced.
- Dates, numbers and currency follow your Home Assistant settings.
- A smaller download: the unused files and fonts of the old notification screen are removed.
- German, Greek, Spanish and Italian cover the new screens, backend error messages are translated, and German uses the formal "Sie".

**Safety and privacy**
- Preconditioning, seat commands and Charge plan changes now check that the signed-in user may control the entities involved.
- Notification buttons such as Lock work only for a user with permission, only for the car that sent them, and an old or reused button does nothing.

### Bug Fixes

**Card & appearance**
- On a phone, scrolling the studio let the card profile row and the settings show above and through the Edit / Live preview switch. The switch now stays directly under the header on a solid background.

**Charging and costs**
- A solar dip or a paused charge with the cable still in started a new session or sent "Charging complete". It now stays one charge until the cable is removed.
- The daily charging chart could add charger energy of one session to battery energy of another. It now uses one basis and says which.
- Power and energy sensors in MW, mW or MWh, or with units in other letter case, were ignored. They are now converted correctly.
- Charging costs used a fixed euro sign. They now use your currency.
- Totals with unpriced charges could read as zero or free. They now show a dash or say how many are not priced.
- Charging time left given in plain minutes now reads in hours and minutes.
- A short cloud dropout no longer marks a whole charge as incomplete.
- A restart during a charge no longer counts the offline time as charging time.
- One damaged stored hour no longer breaks a whole history chart. It is left out and reported.

**Settings**
- Entity fields in Card & appearance (custom chip, action target, and entity mapping when Home Assistant's own picker is not loaded) now search your entities by name or id as you type. On iPhone they offered no suggestions and the id had to be typed by hand.
- **Sensor mapping is out of the way.** Sensors are found automatically, in any Home Assistant language, and Settings just says so. If one is missing, the choice opens by itself; otherwise it sits behind **Change a sensor**: pick the value, see which entity it reads now, and search entities of the same kind with your car's first. Removing a saved choice, or deleting its sensor, goes back to automatic. **Use this entity** confirms when it has saved, and says why when there is nothing to save.

**Notifications**
- "Left open or unlocked" and Live climate could leave a stray message on iPhone when they ended.
- Alerts no longer fire from an old state after a restart, failed live updates are no longer retried every 15 seconds, and a phone removed from an alert has its notification cleared.

**Card and pages**
- With Home Assistant in another language, preconditioning, live status and the Until full switch could fail to find the car's entities.
- The Odometer and 30-day figures in the statistics window were incomplete or differed between tabs.
- The rear-right window opened on the wrong side, short turn signals did not blink fully, and sky backgrounds changed size or ended in a hard edge.
- The Tyres view could stay empty until the page was reloaded.
- The charging curve no longer makes the page jump or the card grow, also when it reloads during a charge.
- The vehicle health ring text no longer overlaps or gets cut off on narrow phones.
- A parked car with a working connection no longer shows an old-data warning.
- Closing a pop-up with × on a phone sometimes did nothing.
- A custom tap action can no longer be confirmed for an unavailable entity.
- An unreadable settings store at start-up could overwrite your saved settings with defaults.
- Closed dashboard pages are now released from memory.

### Breaking Changes & Migration

- **Database upgrade:** saved data moves to database version 3. Existing data is kept. To go back to 2.0.0, restore a backup made before the update.
- **Classic pages retired:** the separate pages and their tab menu are replaced by the Control Center, which now opens by default.
- **Old links keep working:** addresses such as `#card`, `#charging`, `#sessions`, `#notifications`, `#preconditioning`, `#logs` and `#health` open the matching Control Center screen. You do not need to change dashboards or bookmarks.
- **Charge plan permissions:** a non-administrator needs permission to control the plan's switch and times (and Until full, if used). Without it the plan is read-only.
- **Removed settings:** the custom "My diagnostics" sensor list and the separate icon colour of the bottom tiles are gone. Those icons follow your theme colour.
- **Moved settings:** car colour and wheels are under Vehicle, and the car's look is now shared by all display profiles.

### Compatibility & Known Limitations

- Home Assistant 2026.7.0 or later and [Deepal Alternative v1.9.0](https://github.com/Sunek0/ha-deepal-alternative/releases/tag/v1.9.0) or later, as for 2.0.0.
- The Charger limit has not been tried on every kind of charger. Start with Dry run. The Feyree and Tuya cloud EV charger setups have not been confirmed on real hardware.
- Ending live notifications has not yet been confirmed on a real iPhone.
- The export file includes refuellings, but importing it does not restore them yet.
- Refuelling amounts are estimates from your car's sensors until you enter the real figures.
- Maintenance intervals for the reduction gear oils, front transmission oil, cabin air filter and A/C parts are time-based only. This is an interpretation of the manuals, so check your service book.

## 2.0.0 — Charge plan, Car logs, statistics, theme colour and notification colours

> **Before you update:** upgrade [Deepal Alternative to v1.9.0](https://github.com/Sunek0/ha-deepal-alternative/releases/tag/v1.9.0) first. Some card functions, such as the Charge plan, need it.

A big update: a Charge plan, Car logs, a statistics window for your sensors, one new look on every page, and live notifications that follow your card colours. After updating, restart Home Assistant and refresh the dashboard (Ctrl+F5).

### New
- **Charge plan:** set the car's charging schedule from a clock button on the Energy tile, or add a Charge plan tile to the Information row. The **Until full** pill next to the end time removes the cut-off ("Until battery full"). Needs the schedule entities from Deepal Alternative.
- **Charge plan health check:** the Health tab shows whether the plan is on, its times, the plans the car reports and the last 7 days of plan activity, and warns when the switch and the car disagree. It updates by itself.
- **Car logs:** a new page that lists what happened to the car in plain language, newest first, grouped by day: Security (locks, doors, windows, "Left unlocked"), Charging (cable and every charge) and Others (warnings, key fob battery, tyre alarms, preconditioning). Tap a tile to filter. Nothing is sent to the car.
- **Statistics window:** tap Odometer, Fuel, Inside, Humidity or another number tile for a chart (7 days, 30 days, 12 months) and compact figures: distance today, this week and this month; fuel used and the last refuel; average, lowest and highest temperature. Sensors without long-term statistics show up to 30 days of history.
- **Notification colours:** in the Colours tab choose Red, Orange, Yellow or Green for each live notification state (left open or unlocked, closed and locked, climate, charging). The colour comes from your level colours.
- **Theme colour:** pick the card's main colour from nine colours in Card Settings → Appearance. It follows through the card, Energy sheet, Notifications, Costs and Preconditioning.
- **Neon city background:** a palm-lined coastal city for Car View that changes between day, afternoon and night, with a matching neon glow and a real shadow under the car that falls the same way as the palm shadows on the road.
- **Data update rate:** Live, 5 min or 10 min (Card Settings → Advanced) for saved readings and live notification refreshes.
- **Waiting effect:** while a command waits for the car the button shows Sending…, Car waking up or Confirming…; pick Spinning arc, Soft pulse or Neon ring in Card Settings → Controls.

### Improvements
- **One look everywhere:** buttons, switches, tiles, chips and fields share the same shapes, sizes and colours on the card and every Companion page, with press feedback and spring motion (off with reduced motion). Popups on the card are drawers you can drag closed.
- **Card Settings:** options moved to the menu they belong to (nothing is reset), choices are tiles, colour dots and pictures, reorder lists use two columns, and all controls have one height.
- **Live notifications:** redesigned pages with tiles, steppers, icon presets and a "Try it on your phone" bar; phones are picked from a tile grid.
- **Preconditioning:** a redesigned page with state, setup summary and Start/Stop; times follow your Home Assistant clock and time zone.
- **Connection recovery:** if Home Assistant does not reconnect about 10 seconds after you return to the app, the card reloads itself. It never does this with unsaved changes, and at most once a minute.
- **Texts:** about 120 descriptions were rewritten shorter and clearer, and everything is translated in English, Greek, German, Spanish and Italian.
- **Colours:** status colours come from one shared definition, separate from the theme colour; Costs and Preconditioning use the same interface colours as the other pages.

### Fixes
- **Live notifications:** "Left open or unlocked" now ends on iPhone after you lock the car (the end is sent again if iOS misses it) and also when the car has not reported its odometer for a while; it is red when open or unlocked instead of green; the wait time you set (even 0) is kept after a restart.
- **Charge plan:** the window opens only when the car has the plan entities, needs at least 30 minutes between start and end, and has equal-size Start and End fields on a phone, and explains when a plan set in the Deepal app or on the car (S05 PHEV) cannot be changed from here. The health check follows the plan the car actually uses and no longer shows false warnings. The clock button sits beside the Energy tile and works with the keyboard.
- **Statistics:** Last refuel shows the real amount (it was smeared by daily averages), and all figure tiles have the same height.
- **Menus and layout:** the phone menu fits all pages from 320 px up and keeps its place; Companion pages are at most 1200 px wide; Card Settings keep their scroll position; the Health dot is amber for warnings and red only for problems.
- **Card:** no false drop to 0 % in the battery chart; the Energy tile can no longer go blank; waiting buttons are no longer cut off; the page loader and Charging Profiles icons are visible; Enter and Space open the tiles; repeated redraws no longer pile up touch handlers.
- **Companion panel:** unsaved edits are kept when the profile list refreshes in the background, and deleting a profile asks in the same themed window as the rest of the app.
- **Translations:** the green "Active" chip reads Activo / Ενεργό in Spanish and Greek.

## 1.0.0 — Remote preconditioning, complete translations, button layouts and a fuller gallery

### Updating
- Restart Home Assistant after updating (backend files changed), then hard-refresh the browser (Ctrl+F5); in the Companion app, reset the frontend cache if the old text stays.
- Saved profiles, session prices, receipts, settings and notification choices are preserved.
- Preconditioning is new and starts switched off: no schedule runs until you turn on **Scheduled preconditioning**, and no preconditioning notification is sent until you turn on its switch and choose a phone.
- The **Sessions** header totals (energy, cost, priced and unpriced sessions) now follow the chosen period. With no period selected they cover the **last 31 days**; choose a period to see other ranges.
- **One row with scroll** and **One row (everything fits)** are removed. Profiles that used them now show **Main buttons + “More”**. Choose another layout in Card Settings → Controls → Button style if you prefer.

### New features
- **Remote climate preconditioning:** start or stop the cabin climate from a new **Preconditioning** button on the card (a quick panel with temperature and duration bars and a link to the full page) or from **Companion → Preconditioning**. The button is coloured while Companion’s own session runs and shows a pulsing dot when a schedule is set.
- **Preconditioning schedules:** once, daily, Mon–Fri or custom days, either **Start at** a time or **Ready by** a time (the climate starts earlier by the preparation time). Schedules follow the Home Assistant time zone, daylight-saving changes and midnight crossings, can be paused one by one, and never replay an old start after a restart. A schedule more than five minutes late is recorded as missed. Scheduling is off by default.
- **Checked commands:** the car’s data is refreshed before every start and stop and once more afterwards. A command counts as done only when the car’s fresh report confirms it, with up to three attempts (**Advanced: retries and checks** sets attempts, the wait between them and the wait for an answer). If the climate is already on, nothing is changed.
- **Plain explanations:** failures say why in simple words, for example when the car is switched on or being driven (Deepal code 1036), when the sign-in has expired, when too many commands were sent or when the car did not answer. When someone drives the car, the climate is handed over to the driver and no more commands are sent.
- **Battery protection:** choose your own minimum battery level (10–50 %, in 5 % steps), block a start at or below it, stop a running session when the battery drops to it, and choose whether it also applies while charging. The battery reading is refreshed before every start, so a car that was asleep is not blocked by an old reading.
- **Preconditioning notifications:** one switch, one set of events and one phone list, the same on the vehicle card, **Preconditioning → Notifications** and **Notifications → Preconditioning**. The phones are shared with **Live climate**. A message with a **Stop** button appears while the climate runs, and **Send test notification** checks your phone.
- **Notification language:** one setting at the top of the Notifications page sets the language of every notification Companion sends (preconditioning, alerts, charging and live updates). Automatic follows the Home Assistant language; you can also choose English, Greek, German, Spanish or Italian.
- **Your setup in short:** a plain-language summary at the top of the Preconditioning page explains the current choices, including schedules, retries, battery protection and notifications.
- **Activity and diagnostics:** every preconditioning action appears under **Notifications → Recent activity** and in the Home Assistant log, and a diagnostics box shows the current operation, last confirmed state, last successful start and stop, last failure and history.
- **Preconditioning session history:** a **Clear history** button (administrators, with confirmation), automatic removal of entries older than 30 days, and a scrolling box when the list is long.
- **Button layout “Main buttons + “More” on the image”:** the main row stays as before. A small button next to the Settings gear (inside the car image) shows how many buttons are hidden. Tapping it opens the rest in a panel directly under the image. When the main row has a free slot, the “More” button sits in that slot instead.
- **Button layout “All buttons in “More” on the image”:** no button row under the image. Every control opens from the button on the image, five per row.
- **Button layout “Swipe pages”:** swipe the control buttons left and right. Dots under the labels show the page; tap a dot to jump to it. The page you were on stays put when the card refreshes.
- **Rows of fewer than five buttons are centred** in the More panel and on swipe pages, with the same spacing as full rows.
- **Live charging cost:** while the car charges, the cost of this charge is shown as a chip in the charging block (≈ while it is an estimate, **Free** for a free location, **Not priced** until a location is chosen). Choose or change the charging location right from the card; the amount updates at once and a typed receipt is never changed. With the curve on, the location selector is a slim bar with icon-only buttons at the foot of the (now shorter) curve. With the curve off, a small selector appears during the charge and fades away once you save; **Card Settings → Charging → Cost selector while charging (curve off)** turns it off, and tapping the cost chip opens it again. Preview mode shows demo values only.
- **Redesigned charging block:** a header with the charging state, charging type and cost, and a row of figures below (current, remaining time, target). The target also rolls into the Energy tile text.
- **Status stays with the vehicle image:** in Layout settings, Status is a line of the Vehicle image row (with its own on/off switch, no arrows), because status is always drawn on the image.
- **Charging target:** set a goal under the charging settings, **Charging target (%)** (50–100 % in 5 % steps; 0 = off). The card shows the goal and an estimated time in the charging block, marks the goal on the battery ring, and rolls the target into the Energy tile text. At 100 % it shows **Full at** the estimated time. To get a phone alert when the target is reached, use the charging notification together with this setting. This is advisory only: Companion cannot stop charging, and the estimated time is approximate because charging slows near the top.

### Improvements
- **New preconditioning popup on the card:** a compact layout with a live strip (status, cabin, target and battery), temperature slider, Cool, Comfort and Warm quick choices, 5, 10 and 15 minute buttons, a countdown with Stop while it runs, and rows for schedules and phone notifications.
- **Faster, steadier confirmation:** after sending Start or Stop, Companion now asks the vehicle for a fresh report a few seconds later and again while waiting, accepts a report from the same second as the command, and refreshes before any retry so a command that already worked is not sent twice.
- **Stop reasons in plain words:** the stop message and the session history say "Planned duration reached", "Stopped by battery protection", "Stopped by you" and so on instead of a short code, in your language.
- **Confirmations are popups:** deleting a schedule and clearing the session history now ask in a centred popup instead of an inline row.
- **Faster panel reads:** vehicle list, settings and summary requests no longer wait behind saves or archive maintenance.
- **Lighter session export:** exporting a long charging archive reads the data in one pass instead of opening many database connections.
- **Long charging history:** very long history requests return a reduced number of points, so large periods load with less work for Home Assistant.
- **No file read in the main loop:** the notification texts for every language are loaded at startup, which removes a Home Assistant slow-code warning.
- **Easier taps:** navigation tabs, session footer buttons and profile action buttons are 44 px tall.
- **Readable text:** small text in the panel is at least 11 px.
- **Consistent success colour:** the success green in the Sessions and cost areas follows your chosen level colour.
- **Energy tile:** the range figures (km) use the card’s standard text sizes, with bold numbers and smaller units. The energy rings are slightly thicker.

- **Master switch greys out what depends on it:** on the Notifications page, turning the main **Notifications** switch off greys out and locks the devices, quiet hours, live notifications, alerts and the Preconditioning box until you turn it on again. Recent activity stays usable.
- **Preconditioning notifications follow the switches:** when **Preconditioning notifications** is off, the phones, event switches and test button below it are greyed out. When the global Notifications switch is off, the whole section is greyed out with a short message that global notifications are off.
- **One switch style:** the Preconditioning switches now use the same size and blue colour as the card's switches.
- **Charging target mark:** the goal on the battery ring is now a short green line sticking out of the ring instead of a dot.

### Bug fixes
- The refresh button on the card and the health chip now keep their green, amber and red tints, and the notification colours match between the card and Settings.
- Choosing a warm or cool temperature in the preconditioning popup now colours only the temperature number; Start and the active indicator keep their normal colours.
- The Sessions, Notifications and live-climate screens keep their colours when shown outside the area that defines the colour palette (every colour now has a default).
- A rejected authorization is no longer reported as an expired Deepal sign-in; only a real expired sign-in stops retrying.
- Fonts in Settings and the notification page now come from one place, and the blue, red, green and amber accents in Settings and the Energy panel (duplicate and delete profile buttons, the selected navigation tab, info boxes, period buttons and the Save button and unsaved-changes note in local notification settings) now follow your colour palette.
- **Preconditioning is limited to people allowed to control the car:** Start and Stop need control permission on the climate entity, and the buttons are disabled for non-administrators in the card.
- **Preconditioning stays reliable on unload and odd stored data:** background recovery and refresh stop with the integration, a stored session without an end time no longer breaks the status page, and phone delivery results are attached to the right activity entry.
- **Current frontend after updates:** the browser loads the new panel and card scripts after an update, instead of older cached versions.
- **Translated delete and restore dialog:** the deleted-charges dialog and the notification “old data” setting follow your chosen language.
- **Notifications page:** the Preconditioning box sits above Old data protection and uses the same width, padding and margin as the other boxes. On phones the side margins now match the other pages.
- **Narrow phones:** the five main control buttons keep at least 10 px between them and no longer touch at 360 px wide.
- **Popups from the More panel:** a button that opens a popup (for example Dashboard or Tyres) closes the panel behind it, and one tap on the popup’s X is enough.
- **Read-only info tiles:** a tap action set to Toggle on a sensor or binary sensor opens its details, instead of asking for confirmation and then failing. Switches and lights still toggle.
- **Climate “Turn off” on the Live climate notification** now uses the vehicle’s own off command, so the button works.
- **Correct auto-off time:** the start notification shows the planned stop time (for example 5 minutes), not the Ready-by time.
- **Charging cost shows “Free charging”** instead of €0.00 when every priced session is free. Days with only free sessions show “Free” in the Energy history table.
- **Diagnostics headline:** when sensors are unavailable but none are faulty, the headline shows the number of unavailable sensors instead of “All OK”.
- **Curve edits keep your costs:** removing a noisy part of a charging curve no longer changes the saved cost or deletes the meter readings behind it. The curve view still hides the removed part.
- **Imported charging curves use the right unit:** curves restored from the recorder keep the unit your car sensor reports, so power- and energy-priced sessions are costed correctly instead of falling back to the battery estimate.
- **Cost sensor currency:** the cost sensor uses the currency set in Home Assistant instead of always showing EUR.
- **Clear message for unsupported Home Assistant versions:** if Home Assistant changes the Mobile App internals this integration uses, notifications show a clear message asking you to update Deepal Companion.
- **Setup survives a language store failure:** if the saved notification language cannot be read, the integration still loads and follows the Home Assistant language.
- **Saved settings are not reported as failed:** if the reload after a successful save fails, the save is kept and the next update applies the new settings.
- **Deleting a missing display profile reports an error** instead of success, so the card no longer shows a profile as deleted when nothing changed.
- **Summary sensors do not stall setup:** the four Sessions summary sensors are added straight away and fill in when the archive responds; a slow archive is logged.
- **Settings reload in order:** two reloads for the same vehicle run one after the other, so an older reload cannot overwrite newer settings.
- The charging curve of a charge you stopped and restarted now shows the whole charge instead of only the last part, as one continuous line.
- The charging curve is drawn as a step line: each reported current is held until the next change, so no slope is shown between readings the car never reported. Current changes smaller than 0.2 A are not drawn.
- Stretches where the car sent no battery progress for longer than the **A stop longer than this starts a new charge** time are joined by a lighter grey line and shaded area. Hovering or touching one explains that data is missing, with its start, end and duration. Intervals where the battery kept rising are never marked as missing, and a real 0 A reading stays visible. Turn this off with **Highlight Missing Data** in Card Settings → Advanced → Charging curve (on by default).
- A charge that had short "unavailable" moments from the car (for example on 3 November) no longer shows a blank stretch in the middle of its curve.
- The charging Live Activity now has a white title, shows the time left as text (for example "Est. 2h 40m remaining") without seconds, and keeps the green progress bar.
- Card Settings → Advanced now groups the charging options under their own headings: Charging reminder, Charge detection and Charging curve; the battery capacity sits with the vehicle setup.
- **A second Start never reaches the car while a session is running:** if the car's state could not be read at that moment, a second start could send another climate command and move the session deadline. It is now refused with a clear message and nothing changes.
- **Colours follow your palette everywhere:** chip fills, info boxes, the countdown bar, the spinner and focus rings in the preconditioning popup were not tinted on some screens. The Companion dashboard's navigation, workflow badges and status banners now use the same success and warning colours as the card instead of fixed greens and yellows, and the cost and notification pages have built-in fallbacks.
- **Minimum Home Assistant version is now 2026.7.0** (HACS and README), so users on older versions are told before installing instead of getting a broken screen.
- **Show/hide switches in the card settings tell screen readers whether they are on or off**, and name the item they control.
- **Warning yellow is the same everywhere:** the health badge and the notification page use the palette's warning colour. The loading screen of the dashboard now uses the same font as the loaded dashboard.
- **One button and box style across the card, dashboard, cost page and popup:** buttons now share three shapes (round for filters and navigation, 12 px for normal buttons, 16 px for the large action in popups) and session boxes share one radius and padding. The cost page no longer forces its own radius and padding over the dashboard's.
- **Start is always solid green and Stop is always red**, on the card as well as in the preconditioning popup.
- **Quick links from the card's preconditioning popup to the settings:** a small sliders button at the top opens Companion dashboard → Preconditioning, and tapping the notifications text opens the same page scrolled to the notification settings (administrators only).
- **The Companion dashboard's navigation tabs fit on tablets and desktop:** the tab labels (including Preconditioning) no longer run out of space between 761 and 1020 px wide, and the bar is a little wider on large screens.
- **The hover and missing-data bubble on the charging curve always stays inside the graph**, also in a small Sessions popup.
- **Data options menu fits on phones:** Export JSON, Database backup, Import older Recorder charges and Deleted charges now wrap into two columns inside the screen instead of running off the left edge.
- **Preconditioning popup on small phones:** tighter spacing, a stacked duration row, a fitting live strip and a single-column schedule editor on narrow screens.

### Translations
- **Preconditioning is fully translated** into Greek, Spanish, German and Italian: the dashboard page, the card panel, every option and explanation, and the phone messages, activity entries and error explanations, which follow the Home Assistant language.
- **Sessions page in your language:** the page heading, session counts, daily energy chart, tooltips, period tiles (energy, cost, paid price, free share), card labels and the Edit button are now fully translated in Spanish, Greek, German and Italian.
- **Last updated** is translated in the setup lists.
- **Remaining English-only texts translated:** the entity-mapping list in card settings, the Add to dashboard dialog, notification test results, preview and demo messages, setup errors and the Greek names of the charging archive sensors now follow your language, using the same terms as the rest of the integration.
- The new layout names and labels are translated into Greek, Spanish, German and Italian.
- **Session list, Deleted charges and charge dialogs translated:** the filter and sort options, Load more, the export and backup buttons, table headings, the delete confirmation, the status messages and the days-left text now follow your language, including the Delete and Change type prompts in the charging curve.

### Documentation
- New preconditioning picture in the README and the Preconditioning guide, showing the current popup. The old links to pictures that no longer existed were removed.
- New [Preconditioning guide](docs/PRECONDITIONING.md), with matching updates to the README, the user guide, the settings reference, the notifications guide and troubleshooting.
- The README gallery now shows the settings pages, charging locations, charging profiles on the card and the health checks, with refreshed screenshots of the car view, confirmation window, Notifications page and Sessions page.
- The preconditioning guide now shows the card sheet and the Preconditioning settings page with screenshots.

## 0.2.0 — Charging profile order, Energy history and electric-car clean-up

### Updating
- Restart Home Assistant after updating (backend files changed), then hard-refresh the browser (Ctrl+F5). In the Companion app, reset the frontend cache if the old interface remains.
- Saved profiles, session prices, receipts, settings and notification choices are preserved.

### New features
- **Charging profile order:** drag the grip beside a charging profile to reorder it, or focus the grip and use Up/Down. The order saves automatically and is used by the session profile dropdowns. Charging profiles and card settings share the same drag behaviour.
- **Chart zoom:** pinch to change the data range on Energy history (including monthly views), energy-delivery bars and charging curves, with a small reset icon. Ctrl/Command + mouse wheel also zooms. One finger still inspects readings, and zooming never changes saved history or totals.
- **Charging-curve bubble:** hover, tap or use the arrow keys to see the time, current and battery level in a bubble inside the graph, in the card popup, the live card curve and the Sessions popup.
- **Custom entity actions:** choose a tap action for each custom info or diagnostic entity: more info, toggle, on/off, press, navigate, open a URL or none. Read-only sensors can control another entity through an optional target. Toggle, on/off and press can ask for confirmation using the card’s Cancel/Confirm dialog. Long press always opens the original entity’s info.
- **Ten new icons:** power on/off, wallbox, solar, garage, trip, location, timer, Wi-Fi and shield, in the existing card icon style.
- **Live notification activity:** each start and end appears as one entry with Home Assistant-time badges. New entries record what triggered them (items, parking inference, delay, sensor values and report times) and why they ended.
- **Phone notifications in your language:** alert titles and messages, the live charging, live climate and left-open notifications, their buttons (Dismiss, Lock vehicle, Open dashboard, Turn off) and their dates are written in Italian, Spanish, German or Greek when Home Assistant uses that language. Other languages stay English. Alerts you saved earlier keep their saved text until you re-save or reset them.
- **Health indicator:** the Health tab shows a pulsing red dot for warnings or errors and clears after healthy checks. It respects reduced-motion settings.
- **Vehicle connection warning:** a red banner over the vehicle image asks you to check the Deepal Alternative connection and entity prefix when the vehicle is offline or missing.
- **Translated health messages:** every Health check message and fix is now available in Italian, Spanish, German and Greek.

### Improvements
- **Electric vehicles show no fuel items:** a vehicle detected as, or set to, Electric no longer shows fuel in info tiles (including petrol volume), level-colour settings, the Energy history chart and title, or Health checks. Plug-in hybrids are unchanged.
- **Hybrid fuel readings:** the tank-capacity setting, the unused capacity sensor and the 51 L fallback are removed. Fuel percentage uses the fuel level, and litres used come from recorded fuel-volume decreases while driving, with transient drops filtered. No litres are shown when volume readings are unavailable. Saved sessions and settings are preserved.
- **Mobile charging curves:** taller plots, selected readings that stay visible after you lift your finger, and one-finger scrubbing without accidental text selection.
- **Custom entity editor:** action options start collapsed, use the shared field styling and show target, confirmation or path fields only for the chosen action. In the minimal layout the icon and title stay fixed while the settings expand below.
- **Settings navigation:** the tabs use four columns when the editor is wide, then three, two or one as space shrinks.
- **Profile header:** clicking anywhere on the header expands or collapses a profile; keyboard activation works too.
- **One loading animation:** a single, larger rotating ring is used for Energy, curve popups, activity and the dashboard, with reduced-motion support. Switching tabs shows the LK initials inside the ring.
- **Chart contrast:** darker series on light themes, brighter and thicker series on dark themes, shared by Energy history, daily bars and charging curves.
- **Notification page themes:** active notification cards have a pale green background in light mode, inactive switches have a solid grey track and white thumb, selected action buttons share the device-button look, and disabled alerts and live notifications are more muted while their switches stay usable.
- **Home Assistant time everywhere:** notification activity, Health checks, session dates, the card’s day/night fallback and the daily Energy and charging charts use Home Assistant’s configured time zone, including daylight-saving changes. Live notification times follow it too.
- **Energy delivery chart:** monthly charts show a date every five days; each bar keeps its full date in its tooltip.
- **Charging efficiency:** the setting is labelled as the battery-estimate efficiency, and the help explains that measured charger energy and receipt energy bypass it.
- **Faster updates:** the loader, panel and lazy-loaded card assets share one frontend revision, so browsers fetch new files after an update.
- **Italian wording:** corrected following tester feedback, including the Health tab’s “Check again” button.
- **Steadier totals while charging:** the dashboard and Sessions page read one consistent set of figures, so refreshing totals no longer waits for a session save. Repeated requests for the same figures share one calculation.

### Bug fixes
- **Left-open alerts follow your report interval:** a new setting, **Count as parked after**, sets how long the odometer must stay unchanged before the car counts as parked (default 6 minutes). A report that repeats the same odometer value no longer counts as driving, so a parked car now gets its alert even when the car reports every 5 minutes. Set it a little longer than how often your car reports.
- **Clear reason when a live notification ends:** Recent activity now says “Climate turned off”, “Vehicle moving” or “Everything closed and locked”, translated into Italian, Spanish, German and Greek.
- **Charges end 6 hours after the car goes offline:** while the car is unreachable, a running charge keeps its last readings for 6 hours and then closes at its last known reading. A reading from an unrelated sensor (for example the odometer) can no longer close a charge early.
- **English entity names:** the Companion sensors keep their English names in every Home Assistant language, so names no longer switch to Greek.
- **Unlocked alert with one missing sensor:** a stale or unavailable lock-state sensor no longer hides an unlocked car.
- **Electric cars no longer report missing fuel sensors:** Health no longer warns about fuel level or fuel volume on a vehicle without fuel.
- **Left-open and unlocked delay:** “Wait before showing” now uses exactly the seconds you set (default 5 minutes). The hidden five-minute floor and two-minute reduction are gone.
- **Waits restart after interruptions:** if the car is closed or locked, moves (with “Only when parked”), loses its connection or reports unknown or stale readings before the alert is sent, the wait starts again from zero. Restarting Home Assistant also discards a wait that was not yet confirmed. Running notifications keep their state.
- **Stale openings cannot start an alert:** stale, restored or unknown door, window and lock readings no longer trigger one. With parking filtering on, a stale or unknown odometer blocks the start. No new setting or migration is needed.
- **Charging costs update immediately:** switching a saved session to Manual, or saving an edited tariff or total, refreshes the session and the dashboard totals. Battery-based estimates are marked “≈”.
- **Energy units:** W/kW readings are integrated over elapsed time and Wh/kWh meters are differenced. Receipt energy and measured charger energy bypass efficiency.
- **Energy history dates:** “today” and the selected period follow Home Assistant’s time zone, including daylight-saving days.
- **Notification destination field:** its height now matches the adjacent control after a cold load, with the name, path, clear button and arrow centred.
- **Activity order:** notification activity entries recorded in the same instant stay newest first, so paging no longer skips or repeats entries.
- **Summary sensors no longer stall:** a summary calculation that takes too long is stopped, and the sensors recover on a later update instead of staying frozen.

### Good to know
- **Vehicle type is a view setting.** Automatic decides from the fuel sensors; choosing Electric on a hybrid only hides fuel items. The vehicle keeps recording fuel readings and still behaves as a hybrid, and choosing Plug-in hybrid again shows everything.
- **Parked detection is an estimate.** It uses the two-minute odometer-report rule and does not prove the gear is in P; delayed reports or long stops can look like parking.
- Phone notification texts follow the Home Assistant language, not the language of the browser you used to set them up.
- **Default battery capacity:** when you do not enter a kWh value, plug-in hybrids use 18.4 kWh and electric cars use 68.8 kWh. A value you enter is always used.

### Testing
- Added tests for the exact delay, brief closures, stale evidence, movement, disconnection and waits across a restart; manual tariff and total saves, receipt precedence, power integration, meter differences, unit validation and battery-only efficiency; Health checks for electric and hybrid vehicles; notification text translation; and activity ordering.
- Added tests for summary timeouts and recovery, reads that stay consistent during saves, shared repeated calculations and the default battery capacities.

## 0.1.9 — Update Spanish translations

### Changes
- Updated Spanish translations, contributed by **@Sunek0**.

### Contributors
- **@Sunek0** made their first contribution.

[Published release](https://github.com/rmxs/deepal-S05-Companion/releases/tag/v0.1.9) · [Full comparison: v0.1.8…v0.1.9](https://github.com/rmxs/deepal-S05-Companion/compare/v0.1.8...v0.1.9)

## 0.1.8 — German and Italian, light themes and local times

### Updating
- Restart Home Assistant after updating (translation and backend files changed), then hard-refresh the browser (Ctrl+F5). In the Home Assistant app on a phone, use **Settings → Companion app → Debugging → Reset frontend cache** if the pages still look old.
- Your settings, profiles, charging sessions and notification choices are kept.

### New features
- **German** and **Italian** translations for the card, the Companion panel, charging costs, energy history, health and notifications. German uses the formal “Sie”; Italian uses “tu”.
- The card follows the language set in Home Assistant. There is no separate language picker on the card.
- Live charging and status notifications show times in your Home Assistant time zone instead of UTC.

### Improvements
- **Greek and Spanish** now cover the same texts as the other languages, including the charging, energy, cost and notification screens.
- The activity panel, menu button, loading labels and empty-activity message are translated.
- **Cost dashboard:** the energy total shows “≈” when a charge in the period uses the battery-level estimate instead of a measured reading.
- **Energy sheet switch:** the manual explains the “Energy” sheet on the tile switch under Card Settings → Charging. It is on by default for new setups. When it is on, a tap opens the Energy sheet and a long press opens the battery sensor; when it is off, a tap opens the battery sensor.
- **Database backup:** the manual explains where the backup file is saved (`.storage/deepal_companion.backup.sqlite`) and that each backup replaces the previous one.

### Bug fixes
- **Light themes:** the Energy sheet input fields and standard dropdowns no longer appear dark on light Home Assistant themes.
- **Info colour:** the card's default info colour now matches the palette's info colour.

## 0.1.7 — Spanish translation fixes

### Updating to 0.1.7
- Restart Home Assistant after updating, then hard-refresh the browser (Ctrl+F5). In the Home Assistant app on a phone, use **Settings → Companion app → Debugging → Reset frontend cache** if the pages still look old.
- Your settings, profiles, charging sessions and notification choices are kept.

### Changes
- **Spanish texts reviewed for car terms and everyday wording.** Key is now “Llave”, Odometer is “Cuentakilómetros”, Parked is “Aparcado” everywhere, “Locked after” reads “Bloqueado tras”, and “hero” is replaced by “imagen principal”.
- **Charging wording:** “Manual charge” is now “Carga manual”, and the Notification Control Center is “Centro de notificaciones”.
- **Battery and fuel colour labels:** the Spanish names for the red, orange and yellow levels now show as Rojo, Naranja and Amarillo.
- **Other wording:** “Schedule” is “Programación”, “Rolling” is “Carrusel”, and “Database backup” is “Copia de seguridad de la base de datos”.

## 0.1.6 — New Sessions page, light and dark themes and safer saving

### Updating to 0.1.6
- Restart Home Assistant after updating (backend files changed), then hard-refresh the browser (Ctrl+F5) so the new card and panel load.  In the Home Assistant app on a phone, use **Settings → Companion app → Debugging → Reset frontend cache** if the pages still look old.
- Parked alerts are updated automatically at start-up. Open and save an alert once to see the new “Why isn’t it sending?” explanations.

### Changes
- **Card only page**: a second page, **Deepal Card** (`/deepal-companion-card`), shows just the card, with no Companion controls and no profile list. It uses the profile you last chose in Card Settings in that browser, or the first profile. It is hidden from the sidebar by default and keeps working from its address and from notifications. The card fills the full height of the device like an app, edge to edge on a phone; if more blocks appear and the content is taller than the screen, the card grows and the page scrolls normally.
- **Car View background by time of day**: the morning and afternoon backgrounds are a deeper blue sky that suits the dark theme (with a warm horizon in the morning), and the evening is a dusk gradient. The sun and moon sit further inside the picture so they are not cut off on narrow screens. The night background stays dark with the moon and stars.
- Every confirmation window (lock, unlock, windows, trunk, climate, lights, horn, locate, refresh) now looks like the Doors window you get by tapping the lock on the car image: the current state, Cancel and Confirm side by side, and the question underneath.
- **Show “Deepal Card” in the sidebar**: a switch under **Card Settings → Advanced → Sidebar** (off by default). An administrator turns it on, then reloads the browser to see the entry.
- **When you tap a notification**: a **Card only page** button opens that page when a notification is tapped. New installations use this page by default; existing choices, including an empty one, are kept.
- **Profile box redesign**: **Card Settings → Profile** starts closed; the arrow next to the badge opens it. It has a header with a connection badge, an equal three-button row (Duplicate, New profile, Delete) and a **Card design** row with **Design style** and **Max width** (px).
- **Connection badge**: next to **Profile**, **Active** (green) shows that Deepal Alternative is connected to the vehicle cloud, **Offline** (red) that the connection is lost, and **No data** (grey) that its status is not available yet. Hover it for details.
- **Action buttons** (scroll layout): buttons are sized so the next one always shows half, instead of a blank edge.
- **Info tiles**: when the row is wider than the card, the cut edge fades, the same as the action buttons row.
- **Corner radius**: the large and small tiles, the charging box and the charging-costs button share one radius, which follows the card corner in the "no padding" layout.
- **Charging box**: the profile dropdown and Assign button have the same height; helper text and buttons are 12 px.
- **Tile spacing**: the gap between the Temperature and Energy tiles matches the other gaps in the "no padding" layout.
- **Settings button on the vehicle image** has a larger touch area (about 44 px) without changing its look.
- **Action buttons** (Rows layout): a shorter last row is centred instead of left-aligned.
- **Equal spacing**: the space above and below the action buttons now matches the space between the other blocks.
- **Data age badge** on the refresh button sits at the top-right corner of the button.

### New
- **Ultra minimal card design.** A one-line strip with the vehicle name, lock status, total range, battery and fuel, plus two Info tiles on wider cards; it shows the remaining charging time while charging. Minimal now has larger battery and fuel rings and a small range bar beside the kilometres.
- **Two new card designs: Minimal and Modern Cockpit.** Choose them under Profile → Card design → Design style. Minimal is a compact status card (name, lock, last update, total range, battery and fuel) with no image or buttons; below the range it shows the Info tiles you choose in Layout → Info (tap for details, hold for your own actions), in two to four rows on a phone. Modern Cockpit shows the vehicle image, a large total range, battery and fuel rings, climate status, and the usual buttons below. On the Energy and Modern Cockpit designs the vehicle image now spans the full card width with the car centred. Both adapt to the width of the card, keep your saved Sections order and visibility (unused sections are greyed out in the list), and show the charging curve while charging.
- **Sessions page redesign**: key figures for the selected period (energy from charger, cost, paid price per kWh, free share), compact session cards with a battery bar that shows the real start and end level and the charge duration, an icon-only edit button and a highlighted charging-curve button, a denser table with right-aligned numbers, and a short summary instead of a nearly empty cost chart.
- **Energy delivered chart** (7 days by default): daily bars split into free, paid and not-priced charging, with a tooltip for each day. The battery and petrol history also opens on the weekly view.
- **Correct or delete a charge** (administrators). The charging curve popup has tools to change a charge between AC and DC, remove charging-current readings in a dragged time range, and delete the charge. A bin icon next to each session deletes it too. Deleted charges stay under **Data options → Deleted charges** for 30 days, where they can be restored; after that they are removed with their receipt. A deleted charge is not brought back by the Recorder import.
- Greek and Spanish cover the new charge tools, the Deleted charges list and their confirmations.
- **Archive status** diagnostic sensor shows whether the charging archive is OK, degraded or stopped, so a recording problem is visible in Home Assistant without opening the Companion page.

- **Car colour and wheels** are now the same in every display profile of a vehicle. Until you save them for the vehicle, each profile uses the value already chosen in your oldest profile that had one; nothing is overwritten.

### Notifications
- **Alerts now arrive when you leave the car on and unlocked.** The car does not switch itself off, so alerts that wait for a parked car (Unlocked vehicle, Open window/door/trunk, Lights on, Climate left on, Comfort functions left on) could stay silent for hours. A car now counts as parked when its power status is off, **or** when it is on and the odometer has not changed for a while. While you drive, nothing is sent.
- **One time for “Before first alert”.** The old separate “Parked for” setting is gone. The time you set in **Before first alert** is the one that counts, so changing it from 15 minutes to 1 hour changes everything together.
- **New “Car on, not moving for” time** (default 30 minutes). Use it to decide how long you can sit in the car, switched on, before it counts as left behind.
- **Existing alerts update by themselves** when Home Assistant starts. You do not need to open or save them again, and your own times are kept.
- **Advanced conditions** for the five parked alerts (Unlocked vehicle, Open window/door/trunk, Lights on, Climate left on, Comfort functions left on). Switch them on to build your own rule: pick a sensor, a state and how long it must hold (for example “Power status On for 20 min” or “Odometer not changing for 30 min”). Choose per alert whether **all** or **any** of the rows must be true. They replace the default parked check; the default stays when they are off.
- **“Why isn’t it sending?” is clearer.** It now lists each condition with ✓ or ✕, the current value and when the sensor last changed (for example “on (changed 12 min ago)”). A **?** next to every line opens a short explanation of the sensor, when it changes and why it is used. Re-save an alert once after updating to see the new lines.
- **Left open or unlocked** (live notification): it now waits **5 minutes** by default (it was 1), because the car reports about every 5 minutes. The switch is renamed **Only when the car is parked**: it stays quiet while you drive and appears after the car has stopped. Existing waits below 5 minutes are raised to 5.
- **Left open or unlocked** now tells that you are driving from the odometer, so it does not appear and disappear while you drive.
- **Greek and Spanish** cover the new alert settings, Advanced conditions, the “Why isn’t it sending?” lines and the **?** explanations.
- **Unread badge on the notifications button.** The card shows a red number for alerts you have not opened yet. It is saved per Home Assistant user, so it follows you across devices, and it clears when you open the list. A new user starts at zero.

### Fixes
- **Charging efficiency on free profiles**: the field is now always shown. It still drives the estimated energy of free charges, which used a hidden 90% before.
- **Back from the background on a phone**: when you return to the dashboard after some time away, the card and the Companion pages check the connection to Home Assistant, reconnect if it was lost and reload their data on their own, so you no longer need to refresh the page by hand.
- **Saving readings**: a temporary database error is retried a few times before a reading is given up, and a slow database can no longer make the waiting list grow without limit.
- **Sensors**: a sensor that was reporting a value and then becomes unavailable (for example after a restart, until the car wakes up) keeps its last good value; other states are used as they are.
- **Importing charges**: sessions longer than 7 days, implausible energy for the session length, and out-of-order curve readings are rejected.
- **False DC charge after AC charging**: some cars report a DC current (for example 400 A) for a few minutes when an AC charge ends. That reading is now ignored, so the charge stays AC, the charging curve keeps its real shape and the session does not run longer. A DC charge that really starts is still recorded.
- **Interrupted saves**: if Home Assistant stops while the charging archive is still writing, the next start records a warning and keeps the last complete checkpoint.
- **Sensors after entity changes**: renaming or recreating a Companion sensor or the battery entity refreshes only the affected sensors, once.
- **Failed setup**: if setup fails, the integration is fully released, so it can be loaded again without restarting Home Assistant.
- **Large exports**: an export above 25 MB is refused with a message to use Database backup, which saves a complete file.
- **Tariff values**: values that are not finite numbers are rejected instead of being used in price calculations.
- **Notifications page on a light theme**: the alert rows, the device buttons (**Devices to notify**), the quiet-hours time boxes, the **Silent / No notification** switch, the filter tabs (**Basic / Recommended / All**), the live notification rows and the on/off switches kept a fixed dark colour, so their text was almost invisible on a white Home Assistant theme. They now use your theme colours, with a visible border on every row and a clear track on switches that are off.
- **Sessions page on a light theme**: the **Location** and **Sort by** lists and the **Grid / Table** switch were dark with dark text. They now follow the theme.
- **Time and list pickers** on these pages use the light or dark style of your theme, so the clock, the drop-down lists and the scrollbars match.
- **Interior view of the card** (the Climate tab): the temperature on the car screen (for example 23 °C), the **On / Off** label and the power button sat on a dark photo but used the theme text colour, so they disappeared on a light theme. They are now always white.
- **Dark themes look the same as before.** The colours that were fixed on the dark design now come from the theme, so a custom dark theme with other background colours is followed too.

### Checks and maintenance
- The automatic checks now match the shared car colour and wheels introduced in 0.1.6: two checks that still treated them as per-profile settings are corrected to use a real per-profile setting (card design and background), and a new check confirms that changing the car colour is shared by every display profile.
- Light and dark themes were checked on the Notifications and Sessions pages, the other Companion pages, the card designs and the interior view.

## 0.1.5 — Live notification fixes and translations

### Fixes
- **Left open or unlocked** (live notification) no longer appears while the car is switched on or driving. New switch **Only when the car is off**, on by default.
- The **Charging curve** no longer stops at the last current change: the line continues to the current time and battery level, without extra dots. New Advanced setting **Refresh the charging curve every (min)** (default 5) for when the car reports nothing new.
- Live notifications now appear in **Recent activity**: one entry when they start and one when they end.
- Live notifications colour the text with the same card palette colour as the icon and progress bar, also when the timer is off.
- A lost connection (for example after the app returns from the background) now shows a readable message instead of `[object Object]`.
- Companion dashboard, **Card design**: the “Maximum width (px)” label and its hint no longer overlap the field on phones.
- Car View, charging text **At the port**: the guide dot now sits on the port pulse.
- The Energy sheet no longer raises an error in the read-only preview when the charging archive cannot be read.
- An alert whose phones are all held back by their own condition (for example “only when I am away”) now waits and is sent as soon as one phone qualifies. Before, it counted as sent and never arrived.
- **Live charging** ends on the phone when the car stays unreachable longer than the reading age limit, instead of staying there.
- A charge is no longer split in two when the car loses its connection for a while. A charge whose car never reports again is closed after 6 hours at its last known reading.
- Vehicle type **Automatic**: a plug-in hybrid is no longer counted as electric when a charge starts before its fuel sensor has loaded.
- The charging curve stays on the card through a single zero reading in the middle of a charge.
- Costs dashboard: the energy total is now labelled **Energy from charger**. It includes charging losses, so it is higher than the *Energy added to battery* sensor.
- A request with a missing value now answers “Missing value: …” instead of only the field name.
- Greek and Spanish now cover the Companion dashboard, the notification pages, live notifications, Recent activity, the costs dashboard and the charging curve, and fill the gaps in Card Settings that showed mixed-language text.
- Translations no longer change file names, folders and other identifiers shown as hints (for example the photo file names in Card Settings).
- The card shows a readable message when its settings cannot be loaded after a lost connection.

## 0.1.4 — New charging notifications and safer saving

### Notifications
- New alerts: **Charging started**, **Charging almost finished** (time left at or below a limit, default 15 min) and **Charging reached target** (default 80%).
- Saving from two tabs or devices now merges both sets of changes; only the same field changed two ways is rejected.
- Alerts that are switched off or removed clear themselves from the phone.
- Alerts held by quiet hours are sent when quiet hours end instead of being lost.
- Recipient conditions now see the same values as the alert itself.
- **Why isn’t it sending?** on an alert explains step by step why it is or is not being sent right now (switches, condition, delay, send limit, repeat, quiet hours, devices). It only reads; nothing is sent.

### Setup and settings
- Setup keeps the vehicle type you confirmed. A default "Automatic" saved by an older version no longer hides it; only a type you pick in Settings is kept, including Automatic.
- Plug-in hybrids found during setup start with the 18-inch wheels; existing wheel choices are unchanged.
- Export / Reset (YAML) removed from the card settings; settings stay in Home Assistant.
- Number settings (battery capacity, reminder, battery jump, tank) show the label and the value side by side; the long explanation opens under a “?”.
- New Advanced settings: minimum battery gain for the charging-profile reminder (default 3%), how many recent charges it checks (default 10) and the ignored one-off battery jump (default 20%).

### Health
- New **Health** tab in the Companion dashboard: a read-only list of checks for the vehicle sensors, the charging recorder, the database, notification devices, the last notification and charging prices. Each problem says what is wrong and how to fix it. It never changes settings or sends anything.

### Charging
- The profile reminder lists every unanswered recent charge, oldest first; dismissing applies to one charge and one user.
- One odd high battery reading is ignored until the next reading confirms it.

### Fixes after review
- Settings saves from the card, the Companion panel and the card editor now always send the settings revision they were editing. Home Assistant refuses a save without one. If another editor saved first, the stale copy is dropped, the latest settings are loaded and a message asks you to repeat the change.
- Every `.js` in the frontend now has a matching `.gz`, rebuilt on each build; the build stops if one differs and removes `.gz` files left without their `.js`. (Home Assistant serves the `.gz` when it exists, so an out-of-date one would load old code.)
- **Charging costs** is now its own setting (`charging_cost`): when off, the cost block disappears from the card; saved prices, receipts and the Costs dashboard are kept.
- Charges waiting for a profile are kept in their own saved queue, so new charges can no longer push an unanswered one out of view. “Recent charges checked for the reminder” now sets how many reminders wait in line; the rest stay queued. Assigning a profile removes the charge from the queue; dismissing still applies per user and per charge.
- No unanswered charge is dropped any more: the waiting queue no longer stops at 100, and a dismissal is kept while its charge is still queued, so an old dismissed charge cannot reappear.

### Live notifications
- Three Lock Screen notifications now have their own box in the Notifications page: **Live charging**, **Live climate** and **Left open or unlocked**. Each opens its own page with its own settings, so you only see the options that belong to it.
- Each page has a switch, the matching options (show target or outside temperature, which doors, windows, bonnet or trunk to list, how long to wait before showing), a title, an icon, a test button and a stop button. The page is built from the same rows and switches as the other alerts, so it looks and works the same way.
- The title now shows only the useful information (for example "72% · 1 h 20 min left") instead of the notification name, which was cut off on the Lock Screen.
- Icons accept Material Design icons (`mdi:`) only, because the phone app cannot show other icon sets. The list offers the most useful ones and shows the one in use.
- Colours follow the card palette, on the progress bar, the timer and the icon. Doors, windows and the unlocked car show in red.
- "Turn off" and "Lock vehicle" buttons are marked **Android only**, because iPhone Live Activities cannot show action buttons.
- **When you tap a notification** now sits with the old-data protection settings and opens the dashboard page you pick.
- The Live tag is yellow when on and grey when off. The Recommended preset is highlighted in green when it is the one in use.

### Card
- The Settings popup is removed from the card. Settings need administrator rights, so the Settings button now opens the Companion dashboard, where notifications, charging profiles and sessions are managed in one place. The card becomes lighter and non-administrators no longer see a settings screen they cannot use.
- The Settings link is now a small round gear on the image, at the bottom right opposite the lock status. The bottom row is gone, so the card is shorter. The gear is shown to Home Assistant administrators only. Its on/off switch moved to **Card Settings → Layout → On the image**, next to the other things shown on the image.
- The notification button in the top pill now opens a popup with your recent notifications, in the same design as the Notifications page (Load more, delete one or delete all). It no longer leaves the dashboard. Only administrators can see the list.
- The age of the vehicle data now sits on the refresh button as a small tinted badge (now, 1m, 3m, 1h ...), replacing the "Updated ..." line at the bottom. It turns yellow after 2 hours and red after 4 hours, so old data is easy to spot without taking space.
- The block of warning icons at the bottom of the card is gone, together with the "Always all" option. It took a lot of space and, with everything shown, mostly displayed grey icons that needed no attention. Warnings now show as a small red number on the Diagnostics button at the top, and tapping that button opens the full list of indicators. If you hide the Diagnostics button, the warnings that are active still appear as icons in the image corner. Diagnostics is no longer in the list of card sections, because the button replaces it; show or hide the button under Top-right buttons. Your saved choices of which indicators to watch are kept.
- Drag-and-drop sorting of sections, buttons and info items can now move an item to the very first or very last place, and swap the first two or last two items. Before, the dragged row could not be dropped over the first or last row.
- **Lock status** is more honest. The car's cloud is read about every 5 minutes, and an unlock lasts only seconds, so the card cannot always see it.
  - While the engine or power is on, the card shows **In use** instead of a lock state, because the car may lock itself while driving.
  - If the car was driven since the last lock change (engine turned off, or the odometer changed), it shows **Locked after 21:14** instead of an exact time it cannot know.
  - The lock and engine times come from the recorded history, so reloading the integration or restarting Home Assistant no longer resets "Locked at ..." to the restart time.

- The Companion dashboard tab bar now has five tabs and stays on one row; on narrow screens it scrolls sideways or shows only the open tab’s name.
- Edits in the cost and notification forms are saved before you switch tab or profile, so nothing is lost.
- If the card cannot load, it shows a short message with a **Try again** button instead of a technical error.
- The preview note now always matches the state: the coloured box appears only for simulated states, and with **Allow clicks** on it says that clicks change only the simulation. Live controls still show a warning that actions affect your vehicle.

### Updating to 0.1.4
- Restart Home Assistant after updating (backend files changed), then hard-refresh the browser (Ctrl+F5) so the new card and panel load.
- A save from an older, cached card is refused with “Settings revision missing. Reload before saving.” until the page is refreshed.

### Reliability
- Settings saves detect changes made elsewhere and ask you to reload.
- Cost saves are checked before they are written.
- Access checks cover every sensor the vehicle uses, skipping ones that do not exist.
- The archive worker can no longer block unload or shutdown; unexpected errors are logged with a fixed message.
- Cost summaries are recalculated only when something changed (at most every 15 minutes for late readings).
- Greek and Spanish texts updated.

## 0.1.3 — Independent card blocks and saved preferences

- Control Charging costs and Charging reminder independently in Layout → Sections.
- Show preview guidance in a coloured information box.
- Keep selected notification button labels readable and open mobile alert settings at the top.
- Keep the notification header stationary when the Unsaved changes pill appears or clears.
- Restore the selected card profile when reopening the dashboard.
- Save complete notification preferences and recover omitted values from older saved rules.
- Preserve saved profiles, locations, receipts and notification settings during database upgrades.

## 0.1.2 — Charging profiles and reminder preview

- Delete charging profiles with a confirmation and preservation notice; earlier charging sessions and saved costs stay intact.
- Keep deleted presets removed after reload, including an empty profile list.
- Mark charges using a removed profile with an icon to assign another profile; saved costs stay unchanged until edited.
- Automatically select Manual charge when entering a total payment.
- Suggest charging-network names as you type, with custom names supported.
- Test charging-detected reminders in the card preview without changing real charging data.

## 0.1.1 — Setup and first-load fixes

- A clear setup screen with step-by-step instructions and a setup link when no vehicle is available.
- Vehicle menus, profile controls and previews stay hidden until vehicle setup succeeds.
- The dashboard recovers when the vehicle becomes available, without requiring a page refresh.
- Car View image layers retry temporary loading failures automatically.
- Frontend resource URLs follow the installed version so updates load the matching files.

## 0.1.0 — First release

### Release highlights

- **Live charging notifications:** iPhone Live Activities and Android Live Updates bring charging progress and optional remaining time to the Lock Screen. Updates follow the car’s reported readings and work with the dashboard closed.
- **Saved charging curves:** review current over time, changed readings, Low/High current and battery percentages when available. Captured curves stay with each session in Companion’s charging archive.
- **Charging expenses:** use location tariffs, free charging, charger readings or battery estimates; enter receipt energy and total payments; and review costs with session filters, sorting and historical charts.

### Dashboard and card

- Bundled vehicle card and Companion dashboard in one Home Assistant integration.
- Mobile, Tablet and Energy designs with independent display profiles.
- Live Car View, vehicle controls, climate, seats, tyres and diagnostics.
- Card layouts, colours, images, button settings and custom sensor tiles.
- Sortable information tiles and custom diagnostic entities.
- Tile icon colour presets and a custom colour picker.
- Shared settings, interactive previews and Add to dashboard.

### Charging and history

- Permanent charging archive with saved prices and current curves.
- Charging locations, free charging, charger sensors and manual receipt corrections.
- Weekly/monthly history, energy and cost charts, and daily estimated consumption.
- Grid/table session views, database filters and sorting, and six-session pagination.
- Three-column charging cards on wide screens with responsive tablet/mobile layouts.
- Import of available Recorder sessions/readings, JSON export and database backup including captured curves.
- Automatic lossless compression of older sensor readings, bounded background maintenance and archive storage diagnostics.
- Individual receipt updates with conflict checks for simultaneous edits.

### Notifications

- Background vehicle alerts with Mobile App recipients, presets and quiet hours.
- Custom timing, thresholds, severity, icons, messages and supported action buttons.
- Alert previews, test notifications and manageable recent activity.
- Charging Live Activities for iPhone and Live Updates for supported Android devices.

### Guides

- Marketplace, HACS and manual installation instructions.
- Step-by-step user guide, complete menu reference, notification guide and troubleshooting.

### Licence

- GPLv3 for Companion code, with DEC Deepal image credits and retained third-party asset licences.
