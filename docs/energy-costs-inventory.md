# Energy & Costs window — information preservation inventory

Baseline: application 2.1.2, frontend revision `20261212-02` (two separate popups: the Energy Insights
sheet on the battery tile, and the Refuelling sheet with its costs block). After: one window with an
**Energy** and a **Costs** tab, revision `20261212-05`. No value, interaction or action was dropped.

## Energy tab

| Information or action (before) | Before | After | State |
| --- | --- | --- | --- |
| Window title, subtitle, close button | sheet header | shared modal header (sticky) | kept |
| Energy / Costs switch | chips above the sheet body | full-width segmented control under the header | kept, larger target |
| Vehicle state (`Parked`, `Charging…`) | status line in the upper card | compact vehicle status, first line | kept |
| Battery level (%) | upper card metric | vehicle status, **Battery** | kept |
| Petrol level (%) | upper card metric, only with a fuel sensor | vehicle status, **Petrol**; battery-only car: no figure; missing reading: `–` | kept |
| Electric range, fuel range | upper card metric (`Electric range` / `Range`, `Fuel range N km`) | vehicle status, **Range** with the fuel range as its note, same labels as the Control Center | kept |
| Last charge: date, start and end time, level from → to, energy added to the battery | one line under the status | vehicle status footer, `Last charge`, `<time>`, `kWh` unit | kept |
| Period selector Weekly / Monthly | pill row | segment under **Energy history**, capped at 320 px on a wide window | kept |
| Period navigation with the date range and "Last 7 days" | arrows beside the segment | arrows with the range under the segment | kept |
| KPI distance driven | three cards | period card, **Distance driven** | kept |
| KPI energy added to the battery | three cards | period card, **Energy added to battery** (battery side) | kept |
| KPI charging sessions | three cards | period card, **Charging sessions** | kept |
| Charging cost of the period, `n/m sessions priced` | nested "Charging cost" card inside the history card | period card footer: **Charging cost**, value, `n/m sessions priced` | kept, no card inside a card |
| Charging profiles action (`⚙`) | button inside that nested card | **Charging profiles** button in the period card footer; opens the same editor, and the Costs tab action now lands here | kept |
| Charging cost load failure note | note under the nested card | same text in the period card footer | kept |
| Battery & Petrol History: series switches Battery / Petrol | history card | chart card header and switches | kept |
| Axis: Auto / 0–100 %, "fit the axis" | chart card | same switch beside the switches | kept |
| Activity legend, zoom hint, Lowest / Highest / Latest readings | chart card | same place, same rows | kept |
| Daily activity: trips, distance, consumption (folded) | folded card | folded card, after the history | kept |
| Charging sessions: AC/DC, location, start–end, entered energy, cost, Free / pending, charge curve (folded) | folded card | folded card, after Daily activity | kept |
| How it is calculated: battery, petrol, charging and history notes (folded) | folded info toggle | folded card, last | kept |

## Costs tab

| Information or action (before) | Before | After | State |
| --- | --- | --- | --- |
| Month navigator `‹ December 2026 ›` | Refuelling sheet, above the chart | first block under the tabs; no future month | kept |
| Total recorded expenses, distance, cost per km | summary block | financial summary, left 45 % on a desktop | kept |
| Unpriced count, "Fuel costs could not be loaded." | summary block | same summary, as a warning line | kept |
| Electricity / Fuel split bar and legend with each amount | summary block | same summary | kept |
| Expense breakdown: one column per week, total above the bar, unpriced dot, electricity below and fuel stacked | chart | right 55 % panel on a desktop, full width on a phone | kept |
| Chart read-out: tap a week, keyboard arrows and Enter, "€… " tooltip, `aria-label` per week | chart | same, unchanged chart code | kept |
| "This month" list: charges and refuellings by date, kWh and location, litres and €/L, `≈ estimate`, Free, Not priced, Cost pending, Waiting to be archived | list | **Transactions** (this build says "This month" where the month is the only one shown) | kept |
| Edit a refuelling (litres, total, price per litre) | row action | row action, same editor | kept |
| Delete a refuelling with undo | row action | row action, same undo | kept |
| Add refuelling (folded form, one save) | bottom action | action after the list, full width, plug-in hybrid only | kept |
| Charging profiles & tariffs | action, opened the editor in place | action after the list; switches to the Energy tab and opens the profiles editor there, with a clear return | kept, navigation corrected |
| Refuelling bar in the chart and the month navigator shared by charges and refuels | Refuelling sheet | same chart and navigator in the Costs tab | kept |

## Checked states for empty and missing data

| State | Shown | State |
| --- | --- | --- |
| No costs in the month | "No costs recorded this month." under the summary | kept |
| No charges yet | "No charges yet" in the folded sessions card | kept |
| No reading in the range | "No reading in this range" in the chart card | kept |
| Unpriced charging | `Not priced` chip, `—` in the legend, unpriced count in the summary, never `0` | kept |
| Free charging | `Free` chip and `€0.00`, "Free" in the chart tooltip | kept |
| Mixed currencies | total `null` (`—`), each row keeps its own amount and currency | kept |
| Fuel telemetry unavailable | Petrol `–`, fuel range absent, the car stays a plug-in hybrid, refuelling action kept | kept |

## 2.1.4 redesign (revision `20261221-28`): where everything went

| Information or action | Before | After |
| --- | --- | --- |
| Vehicle status, last charge | Energy tab, top | **Today**, first card |
| Items without a price | Costs list only | **Today** (profile buttons and Enter cost) and the Costs list |
| Month total and split | Costs tab | Costs tab, and short on **Today** |
| Period choice | Energy: last 7 / 30 days or custom; Costs: month or custom | one shared choice: calendar Week, Month, Custom (with Last 30 days) |
| Distance, energy added, charge count | Energy period card | **History** figures, plus consumption and petrol used |
| Charging cost of the period | Energy period card | **Costs** |
| Daily activity, charging sessions | folded | **History**, open |
| Battery & petrol chart, How it is calculated | chart open, notes folded | both folded at the end of History |
| Charging profiles & tariffs | button on Energy; Costs switched to Energy | opens inside Costs |
| Control Center: free charging | tile, facts and split | split only ("Free (n)") |
| Control Center: deleted charges | footer button | **More** in the footer |
