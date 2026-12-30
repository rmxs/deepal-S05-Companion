# Feature showcase images

Banners are 1920 × 1080 WebP files in `docs/images/`, generated from the built 2.2.0 frontend (revision `20261229-23`) with synthetic data. All of them were remade for 2.2.0, without a costume on the car, so they fit every season. Every screen in them is taken at the size of a phone (390 × 844). `header.webp` alone was made again for 2.3.0 (revision `20261230-32`), with the same layout and new shots of the 2.3.0 app; the other banners still show the 2.2.0 app. `feature-valet.webp` is new for 2.3.0 and shows the card with Valet active (the `card-valet` shot).

## Rebuild

Icons need an unpacked `@mdi/js` package outside the repository (`npm pack @mdi/js@7.4.47`, then extract it).

```powershell
$env:MDI_DIR = "C:\path\to\package"; node docs/showcase/build.cjs capture
```

```powershell
node docs/showcase/build.cjs banners
```

```powershell
node docs/showcase/build.cjs animate
```

`SHOTS` is the folder of the screenshots, `OUT` the folder of the banners (default `docs/images`), and `ONLY` a comma-separated list of shot names (`capture`) or banner ids (`banners`) to redo just those.

Texts, colours and layouts are in `banners.json`, the design in `template.html`, the demonstration data in `data.js`. The Maintenance data has the shape of the real backend (`tests/fixtures/maintenance_contract.json`). After a change in a backend answer, look at every new screenshot: an old demonstration answer shows an empty or wrong window.

## Replaced (2.1.0)

| Old image(s) | New image |
|---|---|
| header, showcase | header |
| feature-vehicle-overview, feature-battery-range, feature-controls-state, feature-card-only-phone | feature-vehicle-card |
| control-panel-feature | feature-control-center, feature-mobile-experience |
| feature-statistics | feature-statistics |
| feature-confirm-window, feature-command-feedback | feature-safe-commands |
| feature-tyres-warnings, feature-diagnostics | feature-tyres-warnings |
| feature-button-layouts | feature-button-layouts |
| presentation-car-colour | feature-car-colours |
| feature-car-view-day, feature-car-view-dusk, feature-neon-city | feature-car-skies |
| feature-theme-colour, feature-settings-colours | feature-themes |
| presentation-climate, feature-climate | feature-comfort-controls |
| presentation-seats | feature-seats |
| feature-preconditioning, feature-preconditioning-schedules | feature-preconditioning, feature-battery-protection |
| feature-charging, presentation-live-curve | feature-live-charging, feature-liquid-gauge (and its animation) |
| feature-charge-plan | feature-charge-plan, feature-charge-target, feature-charger-limit |
| feature-sessions-page, presentation-curve | feature-charging-sessions, feature-battery-history, feature-energy-analytics |
| presentation-charging, feature-charging-locations, feature-panel-charging-profiles | feature-charging-profiles |
| feature-settings-charging, feature-card-profiles, feature-panel-layout, feature-panel-advanced, feature-settings-appearance, feature-settings-controls, feature-settings-diagnostics, presentation-custom | feature-appearance-studio |
| feature-notifications-page, presentation-notifications | feature-alert-center, feature-quiet-hours |
| presentation-live-iphone, presentation-live-android | feature-live-notifications |
| feature-health | feature-health |
| feature-car-logs | feature-vehicle-activity |

New subjects with no old image: feature-card-energy, feature-maintenance, feature-refuelling.

## Not shown any more

The old iPhone and Android lock-screen pictures were drawings, not screenshots, so they were not remade. The saved charging curve, the charge-cost reminder and custom sensors and buttons have their own banners (feature-charging-curve, feature-cost-reminder and feature-custom-tiles).

## Costumes

`costume-*.webp` are short animations (420 × 280, 8 frames a second) cut from the videos in `docs/videos/`, because GitHub does not play a video file of the repository inside a README. Each one links to its video.

## New in 2.1.4

`feature-departure`, `feature-trips` and `feature-top-view` show the new features. `feature-trips` shows a car without a position, so no place or map is in any picture. `feature-maintenance` shows the current window and is back in the README.
