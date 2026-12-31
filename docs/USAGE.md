# User manual

[README](../README.md) · [Installation](INSTALLATION.md) · [All settings](SETTINGS.md) · [Preconditioning](PRECONDITIONING.md) · [Notifications](NOTIFICATIONS.md) · [Map & Trips](VEHICLE_LOCATION.md) · [Troubleshooting](TROUBLESHOOTING.md)

This manual answers one question at a time: **how do I do this?** Every task has the same parts:

- **Where:** the window or button to open.
- **Steps:** what to press, in order.
- **You will see:** how you know that it worked.
- **If it does not work:** the usual reasons and what to do.

You do not need to read it from start to end. Find your task in the list below. The pictures show a plug-in hybrid with example data; an electric car shows no petrol anywhere.

## What do you want to do?

| I want to… | Go to |
|---|---|
| Know what is where | [The card and the Control Center](#the-card-and-the-control-center) |
| Put the card on my dashboard | [Add the card to a dashboard](#add-the-card-to-a-dashboard) |
| Understand what the card shows | [Read the card](#read-the-card) |
| Lock, unlock, open the windows or the trunk | [Lock, windows and trunk](#lock-windows-and-trunk) |
| Turn on the climate, the seats or the steering wheel | [Climate](#turn-the-climate-on-or-off), [Seats](#heat-or-ventilate-the-seats) |
| Find the car in a car park | [Find the car](#find-the-car) |
| Get newer data from the car | [Refresh the data](#refresh-the-data) |
| See tyre pressures and warnings | [Tyres and warnings](#check-the-tyres-and-the-warnings) |
| Know my real range | [Real range](#see-your-real-range) |
| Charge up to 80 % | [Charge target](#choose-how-full-the-battery-gets) and [Charger limit](#let-companion-stop-your-charger) |
| Charge at night only | [Charge plan](#charge-only-at-certain-hours) |
| Have the car charged and warm when I leave | [Prepare one departure](#prepare-one-departure) |
| Set the price of electricity | [Charging places and prices](#set-the-price-of-a-charging-place) |
| Give a price to a charge, or type a receipt | [Price a charge](#give-a-charge-its-price) |
| See what I spent this month | [Energy and costs](#see-what-you-used-and-what-you-paid) |
| Record a refuelling | [Refuelling](#record-a-refuelling-plug-in-hybrids) |
| Warm or cool the cabin now, or every morning | [Now](#warm-or-cool-the-cabin-now), [Every morning](#warm-or-cool-the-cabin-on-a-schedule) |
| Get a message on my phone | [Phone alerts](#get-alerts-on-your-phone) |
| Follow the charge on my lock screen | [Live notifications](#follow-the-charge-on-your-lock-screen) |
| Not be woken up at night | [Quiet hours](#keep-the-night-quiet) |
| See where the car is and where it went | [Map](#see-the-car-on-the-map), [Trips](#see-your-trips) |
| Know when a door was opened | [Car logs](#see-what-happened-to-the-car) |
| Not forget the service | [Maintenance](#keep-track-of-the-service) |
| Change how the card looks | [Make the card yours](#make-the-card-yours) |
| Make a backup | [Your data](#make-a-backup) |
| Fix something | [When something does not work](#when-something-does-not-work) |

---

# Getting started

## The card and the Control Center

Companion has two places, and they share your settings.

<p align="center"><img src="images/guide/vehicle.webp" alt="The vehicle card" width="240"> <img src="images/guide/overview.webp" alt="Control Center, Overview" width="240"> <img src="images/guide/settings.webp" alt="Control Center, Settings" width="240"></p>

- **The card** (left) is what you use every day: it shows the car and has its buttons. You put it on a dashboard. There is also a full-screen page with just the card, **Deepal Card**.
- **The Control Center** (middle and right) is the **Deepal Companion** page in the Home Assistant sidebar. It has three pages, at the bottom of a phone screen:

| Page | What you do there |
|---|---|
| **Overview** | See costs, energy, the next service, upcoming schedules, charges, alerts and recent car activity. Tap a widget to open it. |
| **Settings** | Everything you set up: **Card & appearance**, **Map & Trips**, **Charger setup**, **Charging profiles & tariffs**, **Alert Center**, **Automation protection**, **Comfort defaults**, **Maintenance setup**, **Data management** and **App**. **Quick access** at the top opens the most used ones. |
| **Health** | Check that everything works, and why something does not. |

**Cannot find a setting?** Type a word in **Settings → Search settings**. It finds every single setting, also by similar words, and opens the right window at the right place.

**Who can change what.** Everyone in your home can read the pages and use the card. Settings, prices, the charge target, the charge plan, alerts and maintenance need a Home Assistant **administrator**. A person who is not an administrator can open the Control Center from the gear or the sidebar and read the pages, but cannot change them.

## Add the card to a dashboard

**Where:** Control Center → **Settings → Card & appearance**

1. Choose the card profile you want to use.
2. Press **Add to dashboard** (it is also at the bottom of **Settings**).
3. Choose the dashboard and the view, and confirm.

You can also do it from the dashboard: **Edit → Add card → Deepal Companion**, then choose the vehicle and the profile.

**You will see** the card on that dashboard. If it was open in another tab, reload that page.

**If it does not work**

- *The dashboard is not in the list, or cannot be changed:* dashboards written in YAML and automatic dashboards cannot be edited by Companion. Use the visual editor of another dashboard, or add `type: custom:deepal-companion-card` yourself.
- *The card says that it does not exist:* reload the page. In the phone app use **Settings → Companion app → Debugging → Reset frontend cache**.

**Only the card, full screen.** Open `/deepal-companion-card` in Home Assistant. To have it in the sidebar, an administrator turns on **Show “Deepal Card” in the sidebar** under **Settings → App**, then reloads the page.

## Read the card

From top to bottom:

| Part | What it tells you | What a tap does |
|---|---|---|
| Big number on the picture | The total range | Opens your [real range](#see-your-real-range) |
| Top-right buttons | Notifications (the red number is what you have not read), view, diagnostics, refresh | Opens each one |
| Lock line | **Locked**, **Unlocked** or **In use**, and since when. The line below says what is open | Opens the lock window |
| Gear at the bottom right of the picture | Everyone; changing needs an administrator | Opens the Control Center (read-only for a non-administrator) |
| Control buttons | The state of each part. The small arrow below shows the rest of the buttons | Sends the command, or opens a window |
| **Temperature** tile | The temperature in the cabin | Opens Climate |
| **Energy** tile | Battery, petrol, ranges, and time left while charging | Opens [Energy](#see-what-you-used-and-what-you-paid) |
| Information strip | Your own choice of figures. Swipe sideways when they do not all fit | Opens the statistics of that figure |

**How old is the data?** The small badge on the refresh button says it: now, 3m, 1h. It turns yellow after 2 hours and red after 4 hours. A parked car sleeps and reports rarely, so an old reading is normal.

**What the lock line means**

- **Locked at 21:14**: the car reported that change.
- **Locked after 21:14**: the car was driven after its last report, and it was locked some time after that. The exact minute is not known.
- **In use**: the car is on. The card makes no claim about the lock, because the car can lock itself while you drive.

**The light under the car** (Car View) has your theme colour when the car is locked and is orange when it is unlocked.

Dates, times, numbers and units follow your own Home Assistant profile (**your name → General**).

---

# Using the car

## Before you press a button

- Every command goes to the real car. The buttons that move or open something ask first: **Cancel** or **Confirm**. The question goes away by itself if you do not answer.
- While the car has not answered, the button shows a moving ring. It becomes normal again when the car **reports** the change, not when the command was sent.
- Commands need a car with mobile signal. A sleeping car needs some seconds more.

You choose which buttons ask under **Card & appearance → Controls → Button behaviour → Ask for confirmation**.

## Lock, windows and trunk

<p align="center"><img src="images/guide/confirm.webp" alt="The question before a command" width="240"></p>

**Where:** the first buttons of the card

1. Press **Lock**, **Windows** or **Trunk**.
2. Read the question, for example **Unlock the vehicle?**
3. Press **Confirm**.

**You will see** the ring turn around the button, then the new state: **Locked**, **Closed**, **Open**. The car in the picture changes too.

**If it does not work**

- *The button is grey and says unavailable:* the car does not report this part right now. Check the [connection](#the-card-says-offline-or-shows-no-data).
- *The ring stops and nothing changed:* the car did not confirm. Press refresh once and look at the state before you try again.
- *A window or door shows open but it is closed:* the last report is old. Press refresh.

## Turn the climate on or off

<p align="center"><img src="images/guide/climate.webp" alt="The climate window" width="240"> <img src="images/guide/seats.webp" alt="The seats window" width="240"></p>

**Where:** tap the **Temperature** tile

1. Drag the point: right is warmer, up is more minutes. **−** and **+** change each value step by step. Nothing is sent yet.
2. Press **Start** and confirm, or hold the button if you have switched the question off.
3. While it runs, drag the point sideways for another temperature. **Stop** ends it at once.

**You will see** the state on the car's screen in the picture change to on, and moving air in the tile.

**Good to know**

- The car switches remote climate off by itself after **15 minutes**. Companion cannot make it longer.
- A start from this window is a [preconditioning](#warm-or-cool-the-cabin-now), which also checks that the car really did it.
- **−** and **+** on the Climate tile are different: while the climate is off they turn it on. The card asks first.

**If it does not work:** the car accepts remote climate only when it is **parked and switched off**.

## Heat or ventilate the seats

**Where:** tap the **Temperature** tile, then **Seats** at the top

1. Tap the red symbol of a seat for heating or the blue one for ventilation. Each tap goes to the next level; after the last level it goes off.
2. Tap the steering wheel to heat it.

**You will see** the small bars under the symbol: one, two or three for the level. A car without one of these functions does not show its symbol.

## Find the car

**Where:** the small arrow under the main buttons shows the rest

- **Flash**: the lights flash.
- **Sound signal**: the horn sounds.
- **Locate**: lights and horn together.

To see the place on a map, use [Map & Trips](#see-the-car-on-the-map).

## Refresh the data

**Where:** the round arrow at the top right of the picture

Press it **once** and wait up to half a minute. The badge goes back to **now** when the car has answered.

**If nothing changes:** the car is asleep or has no signal, for example in an underground garage. Pressing again and again does not help and can make Deepal refuse commands for a while.

## Check the tyres and the warnings

<p align="center"><img src="images/guide/warnings.webp" alt="The diagnostics window with one warning" width="240"></p>

- **Tyres** (button on the card): the four pressures. A yellow or red wheel is outside its limits.
- **Diagnostics** (top-right button): every warning light the car reports. Problems are on top, the rest is folded under **OK**.

**Change the unit or the limits:** **Card & appearance → Vehicle**. Choose bar, kPa or psi, and whether the car, your own limits, or both decide.

Every warning the car reports is always checked. A warning goes away when the car stops reporting it.

## See the car from above

Press the **view** button at the top right of the picture. A parked car stands in a parking bay; a car that is on stands on a road, by day or by night. Doors, windows, trunk and lights follow the real car. The choice stays on this device. The view that opens first is set in **Card & appearance → Appearance → Car image and Car View → View (Car View)**.

## See the history of a figure

<p align="center"><img src="images/guide/odometer.webp" alt="Statistics of the odometer" width="240"> <img src="images/guide/range.webp" alt="The range window" width="240"></p>

1. Tap a figure in the information strip, for example **Odometer** or **Humidity**.
2. Choose **7 days**, **30 days** or **12 months**.
3. Touch the chart to read one moment.

**If the chart is empty:** Home Assistant has no recorded readings for that sensor yet. It fills up from now on.

## See your real range

1. Tap the big range number on the picture.
2. Choose **7 days**, **30 days** or **12 months**.

**You will see** how far you really go on a full battery, and below it:

- **Efficiency**: your real range compared with what the car says. 90 % means that you drive 90 km for every 100 the car promises.
- **Per 1% battery**: the kilometres you drive with one percent.
- **Per 100 km**: the energy you use, and the petrol on a plug-in hybrid.

**If there are no figures yet:** drive for a few days. Companion leaves out trips with the engine running, trips with a charge in the middle and trips that end under 15 % battery, because they would give a wrong result.

---

# Charging

Three settings sound alike but do different things. Choose the one that answers your question:

| Question | Use |
|---|---|
| How full do I want the battery? | [Charge target](#choose-how-full-the-battery-gets) |
| Should my charger stop by itself at that level? | [Charger limit](#let-companion-stop-your-charger) |
| At what hours may the car charge? | [Charge plan](#charge-only-at-certain-hours) |

And for one morning only: [Prepare one departure](#prepare-one-departure).

## Choose how full the battery gets

<p align="center"><img src="images/guide/charge.webp" alt="The Charge target window" width="240"></p>

**Where:** Control Center → **Settings → Quick access → Charge target**, or the limit button on the card's **Energy** tile

1. Move the slider, or press **70%**, **80%**, **90%** or **100%**. **None** means no target.
2. Press **Save**.

**You will see** the goal on the Energy tile. While the car charges, the tile also shows about when it gets there, for example "80 % at ~22:21".

**Important:** the target alone **does not stop** the charge, and it does not change the limit that is set in the car. It is the number that the card shows, that the alert uses and that the Charger limit obeys. To really stop the charge, set up the [Charger limit](#let-companion-stop-your-charger).

**If it does not work:** if **Save** stays grey, nothing changed, or you are not an administrator.

## Let Companion stop your charger

<p align="center"><img src="images/guide/charger-setup.webp" alt="The Charger Setup window" width="240"></p>

**You need** a home charger (or a smart plug that is made for the current of your charger) that is already in Home Assistant and that can be switched off from there.

**Where:** Control Center → **Settings → Charger setup**

1. Under **The charger** press **Change** and choose your charger.
2. Under **How does charging stop?** check what Companion will do, for example "When the switch turns off".
3. Under **Mode** choose **Dry run** first. Companion then only tells you when it *would* stop.
4. Charge once and look at the result. If it was right, change **Mode** to **Live**.
5. Optional: under **Power and energy** choose the power and energy sensors of the charger.

**You will see** "Waiting for 80%" at the top. When the battery gets there, the card says "Stopped at 80%".

**What it does exactly**

- It stops when the battery has been at the target, or above it, for about 45 seconds. The car reports only now and then, so the battery can end 1 or 2 % higher.
- It stops once for each time you plug in, and tries up to three times if the charger does not answer.
- It does nothing when the target is **None** or **100%**.

**I want to charge more today:** press **Charge anyway** on the card. The limit rests until you plug in again. Starting the charger yourself does the same.

**If it does not work**

- *My charger is not in the list:* it has no switch or lock in Home Assistant. Check the charger's own integration first.
- *It never stops:* look at **Mode**. In **Dry run** and **Off** nothing is stopped.
- *The charger shows unavailable:* Companion cannot reach it. Repair the charger's integration; the limit works again by itself.
- *It is a Feyree charger with Tuya Local:* set **Charger type** to **Feyree (Tuya Local)**. For other Tuya chargers keep **Auto (switch or lock)**.

Every option: [Settings, Charger limit](SETTINGS.md).

## Charge only at certain hours

<p align="center"><img src="images/guide/plan.webp" alt="The Charge Plan window" width="240"></p>

The plan is kept in the car, so it works with every charger.

**Where:** the clock button on the card's **Energy** tile, or **Settings → Quick access → Charge plan**

1. Turn on **Scheduled charging**.
2. Set **Start** and **End**.
3. To charge from the start time until the battery is full, turn on **Until full** instead of an end time.
4. Press **Save**.

**You will see** the hours lit on the ring, and under **The car's plan** the word **Verified** when the car has the same hours. This can take a few minutes.

**To stop using it:** turn off **Scheduled charging** and press **Save**.

**If it does not work**

- *Save is grey:* the plan must be at least 30 minutes long and at most 23 hours and 55 minutes. The window says why.
- *The plan was set in the Deepal app or in the car:* turn it off there first. The car does not let Companion change that plan.
- *The car shows other hours:* open **Health** and look at **Charge Plan**. It says what the car has and what Companion sent.
- *The car charges at once although a plan is on:* look at the car's screen, and check that the charger itself has no timer. Two timers work against each other.
- *There is no Charge plan at all:* Deepal Alternative does not give one for this car.

The S05 keeps one active plan. When the car confirms yours, Companion removes older plans that are still on.

## Prepare one departure

<p align="center"><img src="images/guide/departure.webp" alt="The Departure window" width="240"></p>

You say when you leave. Companion works out when to charge and when to warm or cool the cabin. This is for **one** departure, up to 24 hours ahead. For every morning, use a [schedule](#warm-or-cool-the-cabin-on-a-schedule).

**Where:** tap the **Temperature** tile and then **Departure**, or use the line at the end of the Charge Plan window. You can also give it its own button: **Card & appearance → Layout → Control buttons → Departure**.

1. Set the time with **−** and **+**, or tap the time and type it.
2. Switch on what you want: charging, the cabin, the driver seat.
3. Tap a line to change its battery level, temperature or heat.
4. Read the bar: it shows when charging starts, when it is ready and when the cabin starts.
5. Press **Prepare it**. Nothing is sent to the car before that.

**You will see** the prepared departure, with a button **Cancel the departure**. It asks before it cancels.

**Good to know**

- Plug the cable in. Companion cannot do that for you.
- If there is not enough time, the window says how far the battery will get.
- The car has only one charge plan. Companion borrows it, and puts your normal plan back 5 minutes after you leave, or at once when you cancel.
- Keep Home Assistant running until then. While it is off, the temporary plan stays in the car and repeats every day.
- Cancel a prepared departure before you remove or switch off Companion.
- The time is always the time zone of Home Assistant, not of your phone.

**If it does not work**

- *Your normal plan did not come back:* you get a message with its hours, and the window has a button **Put my normal plan back**.
- *The cabin did not start:* the car must be parked and switched off. See [Preconditioning does not start](#preconditioning-does-not-start-or-stops).

---

# Prices and costs

## Set the price of a charging place

<p align="center"><img src="images/guide/tariffs.webp" alt="The list of charging places" width="240"> <img src="images/guide/place.webp" alt="A charging place opened" width="240"></p>

A charging place (a **charging profile**) is where you charge and what it costs: Home, Work, a public network. Do this first, because all costs come from here.

**Where:** Control Center → **Settings → Charging profiles & tariffs**

1. Tap a place, or press **Add location**.
2. Type the **Name**. While you type, known networks are suggested. A suggestion fills in the name only, never a price.
3. Type the price for one kWh, or turn on **Free charging**.
4. Choose the **Energy source**:

| Choose | When |
|---|---|
| **Battery estimate** | You have no meter. Companion works it out from the battery level |
| **Total energy meter** | Your charger has a counter that only goes up. This is the best choice |
| **Session energy meter** | Your charger counts each charge from zero |
| **Charger power** | Your charger reports only how strong it charges now |

5. For the last three, choose the sensor of the charger below. Do not choose a counter that starts from zero every day.
6. Press **Save profiles**.

**You will see** the price beside the name of the place.

**Good to know**

- **Suggest for new charges**: this place is already chosen when the card asks where a new charge was. Only one place can have it.
- **Battery estimate efficiency (%)**: some energy is lost as heat while charging. 90 means that 90 of every 100 kWh you pay reach the battery. After three charges with a receipt of at least 5 kWh, Companion shows the number that your receipts give, with a button such as **Use 84%**.
- Drag a place by its dots to change the order. You can have up to 12.

### The price changed

1. Open the place, type the new price and press **Save profiles**.
2. Charges that are already done **keep their old price**.
3. If older charges must change too, press **Apply to past charges**, choose the **From** date, read how many will change, and confirm.

Charges where you typed the amount yourself never change.

### Delete a place

Open it, press **Delete charging profile**, then **Save profiles**. Old charges keep their cost and show that the profile was removed.

## Give a charge its price

<p align="center"><img src="images/guide/card-reminder.webp" alt="The question on the card after a charge" width="240"> <img src="images/guide/sessions.webp" alt="Charging Sessions" width="240"> <img src="images/guide/price.webp" alt="Editing one charge" width="240"></p>

**The quick way:** after a charge without a place, the card asks **Charging detected**. Choose the place and press **Assign**.

**For any charge:**

1. Open **Charging Sessions**: Control Center → **Overview → All sessions**.
2. Find the charge and press the pencil, **Edit charge**.
3. Choose the **Charging profile**.
4. Press **Save changes**.

**I have a receipt, or I paid another amount**

1. In the same window open **Receipt or manual correction**.
2. Type **Total paid**. If the receipt says how many kWh you took, type them in **Receipt energy (kWh)** too.
3. Press **Save changes**.

**You will see** the amount on the charge, and in the totals of that period.

**Good to know**

- **Total paid** wins over the price per kWh, and the charge keeps its place.
- A charge without a place can still have an amount. It is then called **Manual charge (no profile)**.
- **Not priced** and **Free charging** are different. **Not priced** means that Companion does not know the cost. It is never counted as zero.
- While the car is charging, tap the row with the place under the charging curve on the card to choose the place at once.

**If the card does not ask after a charge:** turn on **Card & appearance → Advanced → Charging records → Charging reminder**. It asks only when the charge has finished and gave at least 3 % (you can change this number there), and only for the last 10 charges.

## See what you used and what you paid

<p align="center"><img src="images/guide/energy.webp" alt="The Energy window on the card" width="240"> <img src="images/guide/energy-more.webp" alt="The Energy window of the Control Center" width="240"></p>

**Where:** the **Energy** tile on the card, or **Energy Insights** on the Overview

| I want to see | Open |
|---|---|
| How the car is now, what this month cost, the last 7 days | **Today** |
| Kilometres, kWh and petrol of every day | **History → Per day** |
| The money: electricity, petrol, every payment | **Costs** |

1. Choose **Week**, **Month** or **Custom**.
2. Use the arrows to go back in time.
3. For your own dates press **Custom**, choose **From** and **To**, and press the check mark. **Last 30 days** is there too. The longest period is one year.
4. Tap a column of the chart to read it.

**You will see** the total, how much of it was electricity and petrol, and the cost for each kilometre.

**If a figure is missing or looks strange**

- *A total says "not priced":* a charge or a refuelling has no price. Open **Today → Without a price** and give it one.
- *There is no cost per kilometre:* it appears only when everything in the period has a price.
- *There is **≈** in front:* it is an estimate, not a measurement. See [How the figures are worked out](#how-the-figures-are-worked-out).

**If the Energy tile opens nothing:** turn on **Card & appearance → Charging → “Energy” sheet on the tile**.

## Look at a charge more closely

<p align="center"><img src="images/guide/curve.webp" alt="A charging curve" width="240"> <img src="images/guide/battery-history.webp" alt="Battery history" width="240"></p>

**See the charging curve**

1. Open **Charging Sessions**.
2. Press the curve button of the charge, **View charging curve**.
3. Touch the curve to read the current and the battery at that moment.

**Zoom a chart:** use two fingers on a phone, or Ctrl and the mouse wheel. Then drag sideways to move. The round arrow above the chart goes back to the whole picture.

**Correct a charge** (administrators, under the curve)

- **AC / DC**: when the type was recorded wrongly.
- **Remove readings**: switch it on, then drag over the part that is wrong. **This cannot be undone.**
- **Delete charge**: removes the charge from lists and totals. You can bring it back for 30 days, see [Your data](#bring-back-a-deleted-charge).

**Battery history** shows the battery level of weeks and months, with charging and driving below it. Find it with **Settings → Search settings**.

## Record a refuelling (plug-in hybrids)

<p align="center"><img src="images/guide/fuel.webp" alt="Fuel and Refuelling" width="240"></p>

**When the car noticed it:** the card shows **Refuelling detected**.

1. Tap it.
2. Check the litres. They come from the car's sensor, so they are an estimate.
3. Type **Total paid**.
4. Press the check mark.

If it was not a refuelling, tap **Not a refuelling** and then tap again to confirm.

**By hand:** open **Energy → Costs** on the card, or **Fuel & Refuelling** in the Control Center, and press **Add refuelling**.

**To correct one:** tap it in the list. An administrator can change the litres, the amount and the time, or delete it.

**If a refuelling was not noticed:** the car reports the fuel slowly, and less than 5 litres is not recognised. Add it by hand. Also check that **Card & appearance → Advanced → Vehicle and sensors → Refuelling detection** is on, see [Refuelling](SETTINGS.md#refuelling-plug-in-hybrid).

---

# Climate before you leave

## Warm or cool the cabin now

<p align="center"><img src="images/guide/schedules.webp" alt="The Preconditioning window" width="240"></p>

**Where:** **Preconditioning** on the card, or **Settings → Quick access → Schedules**

1. Choose the temperature on the ring, or press **Cool 18°**, **Comfort 21°** or **Warm 24°**.
2. Choose the **Duration**: 5, 10 or 15 minutes.
3. Press **Start preconditioning**.

**You will see** first that the command was sent, and then that it runs, when the car has confirmed it. To end it early press **Stop preconditioning**.

**Good to know:** the car allows 15 minutes and only while it is **parked and switched off**. It then switches off by itself.

## Warm or cool the cabin on a schedule

<p align="center"><img src="images/guide/schedule.webp" alt="Editing a schedule" width="240"> <img src="images/guide/comfort.webp" alt="Comfort defaults" width="240"></p>

**Where:** Control Center → **Settings → Quick access → Schedules**

1. Turn on **Scheduled preconditioning**. It is off at first, and no schedule runs while it is off.
2. Press **New schedule**.
3. Choose **Ready by** (the cabin is ready at this time) or **Start at** (the climate starts at this time).
4. Set the time and tap the days.
5. Open **Temperature**, **Duration** and **Seats & steering wheel** if you want to change them.
6. Press **Save**.

**You will see** the schedule with its next run, and the same on the Overview under **Upcoming**.

**Useful choices**

- **Only when needed**: starts only when the cabin is colder or hotter than the limits you set. On a mild day nothing happens, and **Recent runs** says that it was skipped.
- **Repeat → Once**: runs on one date only.
- **Schedule enabled**: turn it off for the holidays without deleting it.
- **Comfort defaults** (in **Settings**): the temperature and duration that every *new* schedule starts with.

You can have up to 20 schedules.

## Protect the battery

<p align="center"><img src="images/guide/protection.webp" alt="Automation Protection" width="240"></p>

**Where:** Control Center → **Settings → Automation protection**

1. Turn on **Battery protection**.
2. Set the lowest level with the slider, from 10 to 50 %.
3. Choose what it does: do not start below this level, stop at this level, and whether it also counts while charging.
4. Press **Apply**.

**You will see** under the ring whether a start is allowed now.

Every option is in the [Preconditioning guide](PRECONDITIONING.md).

---

# Phone alerts

## Get alerts on your phone

<p align="center"><img src="images/guide/alerts.webp" alt="Alert Center" width="240"> <img src="images/guide/live.webp" alt="The alert rules" width="240"></p>

**You need** the Home Assistant app on the phone, signed in to this Home Assistant and allowed to send notifications.

**Where:** Control Center → **Settings → Alert Center**

1. The first time, press **Use recommended**. It turns on three alerts: charging complete, car left unlocked, critical warnings.
2. Open **Delivery**, press **Add a phone** and choose your phone.
3. Press **Save**.
4. Under **Test** press **Send**, and look at the phone.

**You will see** the test message on the phone. The word **Sent** in the list means that Home Assistant accepted the message. It does not prove that the phone showed it.

**Choose which alerts you want**

1. Open **Rules**.
2. Press **Basic**, **Recommended** or **All**, or open a group and switch single alerts on or off.
3. Tap an alert to change it: how long to wait, how often to repeat, **Only when I am away**, **Only while parked**, the text, the icon and the buttons.
4. Press **Save rule**.

**Make your own alert:** **Rules → Custom alerts → New custom alert**. Choose the conditions, write the text and save.

**If no alert comes**

1. **Notifications** must be on, at the top of **Overview** in the Alert Center.
2. Open the alert and press **Why isn’t it sending?** It lists every condition and shows which one is not met.
3. Send a test. If the test does not arrive either, check the notification permission of the Home Assistant app on the phone.
4. New phone? Remove the old one under **Delivery** and add the new one.

All alerts and their options: [Notifications](NOTIFICATIONS.md).

## Follow the charge on your lock screen

**Where:** **Alert Center → Rules → Live notifications**

1. Turn on **Live charging**, **Live climate** or **Left open or unlocked**.
2. Save, if the window asks you to.

**You will see** one message that updates itself while the car charges, with the battery level and the time left, until your charge target when you have set one.

**You need** an iPhone with iOS 17.2 or newer, or Android 16 or newer, with this function allowed in the Home Assistant app. Details: [Live notifications](NOTIFICATIONS.md#live-notifications-on-the-lock-screen).

## Keep the night quiet

<p align="center"><img src="images/guide/quiet.webp" alt="Quiet hours" width="240"></p>

**Where:** **Alert Center → Quiet**

1. Turn on **Quiet hours**.
2. Set **From** and **To**. The hours can pass midnight.
3. Choose **Silent** (the message comes without sound) or **No notification**.
4. Press **Save**.

Critical alerts always get through.

---

# Where the car is and what it did

## See the car on the map

**Where to turn it on:** Control Center → **Settings → Map & Trips** (administrators)

1. Turn on **Enable Map & Trips**.
2. Leave **Vehicle location** on **Automatic**. Companion finds the tracker of the car. If you have another tracker, choose it here.

   **The car gives no position yet?** As a workaround, choose your phone under **Phone fallback → Device**, right below. With CarPlay or Android Auto the rest fills itself. The car appears after your next drive and stays where you park. Once the car gives its own position, that is used. [More](VEHICLE_LOCATION.md#position-from-the-phone).

3. Choose the **Display mode**:

| Display mode | What the card shows |
|---|---|
| **Expandable** | A line with the place. A tap opens the map |
| **Popup** | A button that opens the map window |
| **Summary** | Where the car is, since when, and the trips of today. The map fills the tile. It also works for a car that gives no position. |

**Map button on vehicle image** adds a button on the picture that changes between the car and the map. It works with every display mode. For only this button, choose **Popup** and turn off the Map & Trips button under **Control buttons**.

**Hide unavailable location** takes all of these away while there is no position.

**You will see** the car on the map, seen from above, pointing where it was going. The names of the places (Home, Work) are your Home Assistant zones.

**Go to the car:** open **Map & Trips → Now** and press **Directions to the car**. Your phone's maps app opens.

**If it does not work**

- *A red mark, and the car stands at Home:* the car gives no position. Not every car or account does.
- *Map unavailable:* open any dashboard once and come back.
- *No street name:* Companion never asks an address service. It shows only your own zones.

Everything about the map and privacy: [Map & Trips](VEHICLE_LOCATION.md).

## See your trips

<p align="center"><img src="images/guide/trips.webp" alt="Trips" width="240"></p>

**Where:** **Map & Trips → Trips**. It can also have its own button: **Card & appearance → Layout → Control buttons → Trips**.

1. Use the arrows to change the day or the week, or press the calendar to choose dates.
2. Use the arrows under the map to go through the trips of the day one by one. The map then shows only that trip.
3. Tap a trip for its consumption, battery, petrol, distance, duration and average speed. The latest trip is on top.

**Consumption** is an estimate. A trip under 5 km, or one that used less than 5% of the battery, has no average and shows a dash.

**Car GPS** or **Phone GPS** says which one drew the line. Lines saved before this version do not have it.

A stop of up to 10 minutes stays in the same trip. A charge or a refuelling always ends it.

**Lines on the map:** an administrator can turn on **Save trip lines** below the trips. The places are kept for 90 days, only in your own Home Assistant. **Delete saved lines** removes them all. The switch appears only for a car that reports its position.

**A dash** means that the car did not report this value. **About** means that the exact time is not known.

## See what happened to the car

<p align="center"><img src="images/guide/activity.webp" alt="Car logs" width="240"></p>

*Who opened the trunk, and when? How long was the car unlocked?*

**Where:** Control Center → **Overview**, the recent car activity, or type "Car logs" in **Settings → Search settings**

1. Each row is one part of the car. A bar shows from when to when.
2. Tap or slide on the board. The card below says what happened at that moment.
3. Press **Every change with its time** for the exact list.
4. Use the arrows or the calendar for another day.

The log keeps 30 days. The car reports about every 5 minutes, so a door that opened and closed in between may be missing. The log says what happened, never who did it.

---

# Maintenance

## Keep track of the service

<p align="center"><img src="images/guide/maintenance.webp" alt="Maintenance" width="240"> <img src="images/guide/mainsetup.webp" alt="Maintenance setup" width="240"></p>

**Set it up once** (administrators): Control Center → **Settings → Maintenance setup**

1. Type the date you got the car and the mileage it had then.
2. Under **Vehicle history** choose **New vehicle**, or type the date and mileage of the last service.
3. Plug-in hybrid: choose the **Driving conditions**.
4. Press **Save**.
5. Turn on **Maintenance reminders** and choose the phones. Companion tells you 30 and 10 days, and 1,000 and 500 km before.

**You will see** two rings: the days and the kilometres that are left. What comes first counts.

**After a service**

1. Press **Record Service**.
2. Tick what was done, and type the date and the mileage of that day.
3. Add the cost and notes if you like, and save.

The countdown of these items starts again from there.

**Change an interval:** open **Schedule**, tap an item and set your own months or kilometres. The factory values come from the official Deepal S05 manual.

This is a reminder only. The manufacturer's service book and your workshop decide.

---

# Make the card yours

<p align="center"><img src="images/guide/card.webp" alt="Card and appearance" width="240"></p>

**Where:** Control Center → **Settings → Card & appearance**

At the top choose **Edit** to change something and **Live preview** to see it. On a wide screen both are side by side.

| I want to | Open |
|---|---|
| Move or hide a part of the card | **Layout → Sections** |
| Show or hide the name, plate or range on the picture | **Layout → On the image** |
| Choose the buttons and their order | **Layout → Control buttons** |
| Choose the figures of the information strip | **Layout → Info** |
| Show a device of mine, for example the garage door | **Layout → Info**: choose the **Entity**, type a **Label**, press **Add** |
| Change the background, the car view or the theme colour | **Appearance** |
| Turn the car to the other side | **Appearance → Car image and Car View → Car side (3/4 view)** |
| Choose which buttons ask before they send | **Controls** |
| Change the text while charging | **Charging** |
| Change the colour of my car and the wheels | **Vehicle** |
| Say if the car is electric or a plug-in hybrid | **Vehicle → Vehicle type** |
| Choose other sensors, or my own photos | **Advanced → Vehicle and sensors** |
| Change the colours of battery, fuel and live messages | **Advanced → Look** |

**You will see** each change at once in the preview. Wait for the message that it was saved before you leave.

**The preview is safe.** The simulated states (parked, charging, doors open) never send anything to the car. Only **Live** together with **Allow clicks** sends real commands.

## Use a different card on the phone and on the tablet

1. Open **Card profile** at the top.
2. Press **Duplicate** or **New profile**, and give it a name.
3. Choose the **Design style** and change what you like.
4. On the tablet's dashboard, edit the card and choose the new profile.

The history, the prices and the alerts stay the same for both.

## Change the order of the Overview

1. Press the small dashboard symbol next to the title **Overview**.
2. Drag the widgets by their handle.
3. Press **Save**. **Reset to default** brings back the first order.

Each person has their own order, and the phone and the computer have one each.

## Dress the car for the season

**Where:** Control Center → **Settings → Card & appearance → Appearance → Costume (Car View)**

The car can wear a costume in **Car View**, from the side (3/4) and from above: Christmas, New Year, Carnival, Easter bunny, Summer, Halloween, Ghost or Tron.

- **Automatic (by the calendar)** is the normal choice. It puts on the costume of the season. The list under the setting shows what the car wears now and the dates of every period.
- Choose one costume to wear it all year, or **No costume** to wear none. Tron is worn only when you choose it.

| Costume | Days |
|---|---|
| Christmas | 1 to 29 December |
| New Year | 30 December to 6 January |
| Carnival, in Greece and Cyprus | Tsiknopempti to Clean Monday, 59 to 48 days before Easter |
| Carnival, in Germany, Austria, Switzerland, Italy, Spain, Portugal, France, Belgium and the Netherlands | Thursday to Shrove Tuesday, 52 to 47 days before Easter |
| Easter bunny | Palm Sunday to Easter Monday |
| Summer | 1 June to 31 August |
| Halloween | 20 to 29 October |
| Ghost | 30 and 31 October |

Easter follows the country set in Home Assistant: the Orthodox one in Greece, Cyprus, Bulgaria, Romania and Serbia, the Western one elsewhere. In the other countries Automatic does not use the Carnival costume, but you can still choose it.

The costume is not shown while the car charges, but it stays on while a door, a window, the hood or the trunk is open: only the part of the costume that touches what is open goes away. The Ghost is one sheet, so it lifts: off the near side for a door or a window, off the front for the hood, off the rear for the trunk, and it falls back when you close them. The picture shows the door, the hood or the trunk open once the sheet is out of the way, about two seconds later; the texts and tiles do not wait.

---

# Your data

## Make a backup

<p align="center"><img src="images/guide/data.webp" alt="Data management" width="240"></p>

**Where:** Control Center → **Settings → Data management**

- **Database backup → Create** saves a copy of everything on the Home Assistant server, in `.storage/deepal_companion.backup.sqlite`. Each new copy replaces the one before, so copy the file elsewhere if you want to keep it.
- **Export JSON → Download** saves your charges as a file on this device.

Keep your normal Home Assistant backups too. They contain Companion's data.

## Find charges from before Companion

Under **Import older Recorder charges** press **Look for them**. Companion searches the Home Assistant history. What Home Assistant has already deleted cannot come back.

## Bring back a deleted charge

Next to **Deleted charges** press **Open list**, then **Restore**. After 30 days a deleted charge is gone for good.

## Update Companion

Your settings, prices, charges and alerts stay when you update. After the update **restart Home Assistant** and reload the page. In the phone app use **Settings → Companion app → Debugging → Reset frontend cache**.

---

# When something does not work

## First, look at Health

<p align="center"><img src="images/guide/diagnostics.webp" alt="Health" width="240"></p>

**Where:** Control Center → **Health**

1. Press **Check everything**.
2. A part that is not **OK** has a problem. Open **Reports** to read what is wrong and what to do.
3. To ask for help, press **Copy diagnostics** and paste it into your message. Read it first and remove anything private.

This page only reads. It changes nothing.

## The card says Offline or shows no data

The data comes from **Deepal Alternative**, the integration that talks to the car's cloud.

1. Open **Settings → Devices & services** in Home Assistant and look at **Deepal Alternative**. If it asks you to sign in, do it.
2. Check that the Deepal app shows the car. If it does not, wait: the cloud or the car has no connection.
3. If only Companion shows nothing, reload the page and look at **Health**.

**Connection lost** is something else. Home Assistant shows it when the phone was asleep. Wait a few seconds; the page connects again by itself.

## The data is old

A parked car sleeps and reports rarely. An hour is normal. Press refresh **once**. If nothing changes, the car has no mobile signal, and the data comes when it drives out.

## A button does nothing

1. The car may be asleep. Wait for the ring to stop.
2. Refresh once and look at the real state.
3. "Too many commands": wait some minutes and do not press again.
4. "The Deepal sign-in has expired": sign in again in **Deepal Alternative**.

## Preconditioning does not start, or stops

| What you see | What it means |
|---|---|
| The car is switched on or being driven | Remote climate works only when the car is parked and switched off |
| The car did not answer in time | It sleeps or has a weak signal. Try again in some minutes. For more time: **Automation protection → Retries and checks → Verification time** |
| Blocked by the battery | The battery is under your limit, see [Protect the battery](#protect-the-battery) |
| A schedule did not run | **Scheduled preconditioning** is off, the schedule is off, or Home Assistant was not running at that time. More than 5 minutes late counts as missed |
| A schedule was skipped | **Only when needed** is on and the cabin was already comfortable |
| It stops after 15 minutes | That is the limit of the car |

## The charge does not stop at my target

The target alone does not stop anything. Set up the [Charger limit](#let-companion-stop-your-charger) and check that its **Mode** is **Live**. With a public charger, or without a charger in Home Assistant, set the limit in the car.

## A charge is missing or cut in two

- The car or Home Assistant was not reporting. A charge with such a hole shows **data gap** and keeps the energy that reached the battery.
- Check that the right period and "All charging profiles" are chosen.
- Look under **Data management → Deleted charges**.
- For an old charge try [Find charges from before Companion](#find-charges-from-before-companion).
- Is one charge often shown as two? Raise **Card & appearance → Advanced → Charging records → A pause longer than this starts a new charge (min)**.

## The cost is wrong

1. Open the charge with **Edit charge** and look at the place and its price.
2. Without a meter, the energy is an estimate. Type the kWh of the receipt, or correct the efficiency of the place.
3. A new price does not change old charges, see [The price changed](#the-price-changed).

## There is petrol on my electric car, or none on my hybrid

Open **Card & appearance → Vehicle → Vehicle type** and choose **Electric** or **Plug-in hybrid** instead of **Automatic**. No data is deleted.

## A setting is missing after an update

The browser still shows the old files. Restart Home Assistant, then reload the page (Ctrl+F5 on a computer). In the phone app use **Settings → Companion app → Debugging → Reset frontend cache**.

## Your problem is not here

See [Troubleshooting](TROUBLESHOOTING.md) for more cases and for what to write when you report a problem.

---

# Good to know

## How the figures are worked out

- **Energy added to battery** is what reached the battery. **Energy from charger** is what the charger gave. The second one is higher, because some energy is lost as heat. You pay for the second one.
- **≈** means an estimate. The energy is measured only when the place has an energy meter or when you typed a receipt.
- **Not priced** means that the cost is not known. It is left out of totals, and it is never zero. **Cost pending** is the same for a refuelling.
- **Different currencies** are never added together.
- **Cost per kilometre** is all you paid in the period, divided by the kilometres of the odometer.
- **A drive or a charge over midnight** is divided between the two days.
- **Petrol of each day** is an estimate from the car's range and fuel readings. **Awaiting fuel reading** means that it will be corrected with the next reading. **Unallocated fuel** is petrol that does not belong to one day.
- **A day under 5 km** shows kWh, because an average for 100 km would say nothing. The average petrol use appears for periods over 50 km.
- **Missing car data** in a curve is a time when the car did not report. Nothing is invented there.

## Miles instead of kilometres

There is nothing to switch on in Companion. It follows the unit of your **odometer** in Home Assistant.

1. In Home Assistant open the odometer entity of the car and press the gear.
2. Set **Unit of measurement** to `mi`.

**You will see** miles everywhere: distances, mph, use for 100 miles, cost per mile, and the service schedule of the United Kingdom. Change it back to `km` in the same way. Nothing that you saved is changed.

## Dates, times and numbers

They follow your own Home Assistant profile: date format, 12 or 24 hours, number format and language. Some date pickers are drawn by the browser and may look different, but the right value is saved. **Departure** always uses the time zone of Home Assistant.

## Light and dark

The card and the pages follow your Home Assistant theme. The pictures of the car stay dark in both.

## What is remembered, and where

- For the whole home, in Home Assistant: card profiles, charging places, charges, alerts, schedules and maintenance.
- For each person: the order of the Overview, the period you chose in Energy, and which notifications you have read.
- On each device: the view of the car.
