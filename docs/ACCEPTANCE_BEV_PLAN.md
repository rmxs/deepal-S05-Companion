# BEV start-only Charge Plan — manual acceptance

Status: **hardware acceptance pending**. No BEV, charger or live Home Assistant was available. Everything
that can be checked without a car is covered by synthetic tests; the steps below are the part only an owner
or an authorised BEV tester can do.

Owner confirmation (recorded 2026-12-13): the Product Owner has confirmed the intended behaviour of a BEV
start-only Charge Plan. With no end time configured, charging is **not** stopped by a scheduled end-time
operation; the plan only starts the charge. The earlier recommendation to label the feature experimental is
**not** approved, and the implementation is kept as it is. This confirms the intended behaviour; it is not a
test on a real BEV, so the hardware acceptance below stays pending.

Finding: R-08 (EV start-only plan, `end=None`, never checked on a real BEV). Related: R-09 (private Deepal
Alternative module), R-12 (transport end), R-15 (invented end, intentional).

## 1. What is being accepted

On an S05 EV the car and the Deepal app allow a charge schedule with a start time and **no end time**. The
`deepal.set_charge_schedule` service of Deepal Alternative always needs an end time, so the integration calls
the same private function that the Deepal Alternative "Until full" switch uses, with no end
(`custom_components/deepal_companion/plan_health.py`, `_send_without_end`).

Accepted when: the plan is saved, the car shows it as a start-only schedule, the charge starts at that time,
and Companion never shows an invented end time.

## 2. Required vehicle and integration

| Item | Requirement |
| --- | --- |
| Vehicle | Deepal S05 **BEV** (powertrain `ev`) |
| Deepal Alternative | v1.9.0 or newer, with `custom_components.deepal.charge_schedule` present |
| Deepal Companion | 2.1.4, frontend revision `20261224-03` |
| Plan entities | schedule switch, start time, end time (the plan entity set) |
| Until full switch | **absent** on this car. If it exists, this procedure does not apply (use Until full) |
| Permissions | the tester's Home Assistant user may control all three plan entities (no administrator needed) |
| Deepal app | logged in, so the saved plan can be compared |

## 3. Initial state

1. Car parked, awake, cloud connection **on**, battery between 50 % and 70 %.
2. Charger **not** plugged in for the first pass (the plan is a schedule, not a charge now).
3. Charge schedule in the Deepal app: **off**, or a plan the tester can overwrite.
4. No climate session and no other Companion command running.
5. Open the Companion panel and note the plan area text. It must show the plan as off or unknown.

## 4. Pass A — start-only plan

1. In the Charge plan editor set **Start 01:00**, no end, schedule **on**. Save.
2. Expected backend request (plan log or `Recent activity`):
   `deepal.set_charge_schedule` with `enabled: true`, `start_time: 01:00`, `end_time: ""`, and a result
   `accepted`. The private call passes `None` as the end.
3. Expected UI: the plan reads "start only", no end time, no error.
4. Expected car: the Deepal app shows the plan at 01:00 with no end; the car charges at 01:00.
5. The next morning, confirm one charging session in Companion. Its start is the charge start, not 01:00
   plus 8 hours.

Failure: an error toast, a plan log row `failed`, a shown end time of 09:00, or a charge that stops by itself.

## 5. Pass B — fixed plan shorter than 30 minutes

The minimum window is 30 minutes and the maximum is 1435 minutes. Deepal Alternative refuses a shorter window on
the S05 (1.11.0: "at least 30 minutes"), so Companion says it before anything is sent.

1. Set **07:00–07:15**, schedule on, save.
2. Expected: the message "The end time must be at least 30 minutes after the start time." and **no** service call.
   The plan in the car stays as it is.
3. Set **07:00–07:30** and save. Expected request: `set_charge_schedule` with `start_time: 07:00`,
   `end_time: 07:30`, `enabled: true`.
4. A shorter window that was stored earlier by the app or the car can still be switched **off**. Expected request:
   `enabled: false` with its own times.

## 6. Pass C — switch the plan off

1. With the start-only plan saved, turn the schedule **off** and save.
2. Expected request: `set_charge_schedule` with `enabled: false` and a transport end of start + 8 hours
   (09:00 for a 01:00 start). This value is a service requirement. It must **never** appear in the editor, on
   the card or in the Control Center as the owner's end time.
3. Expected: the car and the app show the plan off; no charge starts.
4. Recovery: if the app still shows the plan on, turn it off in the app and repeat. Companion never sends a
   command on its own.

## 7. Diagnostics to collect

- Plan log rows for every attempt (service, data, `accepted`/`failed`, `strategy`, `time_zone`).
- Health page: any plan-related item.
- Home Assistant log lines for `deepal_companion.plan_health` at the time of the save.
- A screenshot of the editor before and after the save, and of the Deepal app plan page.

## 8. Failure conditions (stop and report)

| Condition | Meaning |
| --- | --- |
| `ImportError` message about Deepal Alternative | the installed version lacks the private module (R-09) |
| Plan saved but the car shows a different end | the private call did not carry the intended plan |
| Charge stops before full with no target set | an invented end is acting as a limit: stop the test |
| Two charges appear for one plan | a duplicate command; do not repeat the save |
| `end_time` 09:00 shown as the owner's end | transport value leaked into the UI |

## 9. Home Assistant Date and Time Compliance (permanent acceptance rule)

All user-visible dates and times in every future round, including acceptance screens, must follow the effective Home Assistant date format (`DMY`, `MDY`, `YMD`, `language`, `system`), time format (`12`, `24`, `language`, `system`), language/locale and time-zone preference (`server`/`local`). Use the shared `source/ui/formatters.js` helper through `window.__DEEPAL_COMPANION_UI`; never add a hard-coded ISO date, US or European order, AM/PM assumption, direct `toLocale*`/`Intl.DateTimeFormat` presentation path or UTC conversion that shifts a date-only day. Machine values, payloads, storage, date-only values and scheduling execution hours stay unchanged. Acceptance requires `node tests/test_formatters.cjs`, the `haCompliance` checks in `tests/test_preconditioning_ui.cjs`, and the affected chart/Control Center/card regressions to pass; a preference change must alter only what is shown. This compliance rule is part of every final release validation and is not waived for a hardware acceptance round.

## 10. What is already covered locally

- `tests/test_charge_plan_policy.py`: start-only disable sends the transport end and nothing else.
- `tests/test_plan_until_full.py`: Until full needs no end, no duration rule, and no end is shown.
- `tests/test_charge_plan_full.cjs`: owner Until full flow in the vehicle-card editor (start 14:00, no end, Save plan, mocked payload, authoritative state, reopened editor), HA 12/24-hour display with identical payload, and Car time zone; Control Center Until full save is covered by `tests/test_control_center.cjs`.
- `tests/test_preconditioning.py`: overlapping and skipped runs (DR-14 rule).
- `tests/test_charge_plan_policy.py::ClockText`: only `HH:MM` is a clock time (DR-10).

Hardware acceptance is **pending** until the steps above are done on a real BEV.
