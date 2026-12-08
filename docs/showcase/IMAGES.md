# Feature showcase images

Banners are 1920 × 1080 WebP files in `docs/images/`, generated from the built 2.1.0 frontend with synthetic data.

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

Texts, colours and layouts are in `banners.json`, the design in `template.html`, the demonstration data in `data.js`.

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
