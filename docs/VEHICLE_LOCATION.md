# Map and trips

Optional. Off by default: an existing card does not change.

## What it does

The card reads **one** Home Assistant `device_tracker` and shows where the car is on Home Assistant's own map.
No API key, no subscription, no second map library and no external geocoding.

Settings live in **Card & appearance → Layout → Map and trips**:

| Setting | Default | Meaning |
|---|---|---|
| Enable Map and trips | off | Adds the feature to the card. |
| Location entity | empty | Empty = automatic discovery of the vehicle's own tracker. A tracker that is unknown or unavailable today can still be chosen. |
| Display mode | Expandable | *Embedded*: a compact ambient map in the card. *Expandable*: a compact location strip that opens the map. *Popup*: one Quick Action that opens the window. *Hero map*: a button in the vehicle image switches that area between the vehicle and the map. |
| Hide when the location is unavailable | off | Off: the map stays, with the car at Home and a red mark. On: no empty place and no map. |

Automatic discovery only looks at trackers of the same Home Assistant device as the car, or a tracker with the
vehicle prefix. Phone, person and other cars' trackers are skipped; when two candidates are equally good the card
chooses nothing and asks you to pick one.

## The four display modes

Exactly one mode is active at a time; the modes are presentation choices of the same reading.

- **Embedded — ambient map.** A full-width map, about 140 px high, with the zone name, the GPS status and a small
  fade into the card. There is no border, no title bar and no second card: the map is part of the card's surface.
  Tapping the text opens the shared window.
- **Expandable — location strip.** A compact row, about 68 px high, with the zone icon, the zone name and one short
  status line. It creates no map while it is closed. Opening it shows the map on the same surface, with an **Open map**
  row for the shared window.
- **Popup — location control button.** Only the button described below, nothing else on the card.
- **Hero map — the vehicle image area.** A new button in the hero's own toolbar switches that area between the vehicle
  view and the map. It is read-only and never sends a command. The card keeps its height, the control buttons, the
  tiles and every other section do not move, and the view returns to the map only while the page is open (it is not
  saved). With the location hidden the button is hidden too and no map is created.

**The location control button** is available in every display mode: one read-only button in the Control Buttons, with the
zone icon and name. It opens the **Map and trips** window at **Now** and never sends a command.
Turn it on or off and move it in **Card & appearance > Layout > Control buttons**. While Map and trips is off it is greyed
out there.

The selected view is kept during ordinary state updates. Two cards on the same page keep their own view.

A fifth choice, **Summary**, shows the place, the time parked and the trips of the day, also for a car without a position. See [Map and trips](USAGE.md#21-see-the-car-on-the-map).

## What it shows

- The zone name and icon of your own Home Assistant zones (Home, Work, Garage, any zone you made).
- **Away** when the car is outside every zone. There is no street address, city or place lookup.
- **A map while the car has no position.** When the tracker reports nothing yet (`unknown`, `unavailable`), when the
  entity is gone or when its coordinates are unusable, the map is drawn at your own **Home** zone from Home Assistant
  (`zone.home`), with the caption **Map shows your home zone**. The words stay **Location not available** and the
  home zone is never presented as the car's position: the car is drawn there with a **red exclamation mark**. A home
  zone without coordinates, or a Home Assistant without a `zone.home`, keeps the short note with no map.
- GPS accuracy, the last update and the zone in the shared window, when they exist. Empty rows are not shown, and
  each time says what it measures (see below).
- A reading is a position only when the coordinates are finite and inside -90…+90 / -180…+180. A `0, 0` pair is a
  real pair, never a missing one; a missing value is never replaced by `0, 0` or by the home coordinates.

A parked car can keep the same coordinates for a long time, so there is no fixed expiry. The window keeps the two
times apart, and the words say which one is shown:

- **Last GPS fix** is the GPS observation time of the tracker (`last_seen`, `last_reported` or `gps_updated`). It is
  a position time. It is shown only when the tracker gives one.
- **Last tracker update** is the last change of the tracker entity in Home Assistant (its state `last_updated`). It
  is not a position and not a GPS fix: the entity can change without a position. A tracker with no position shows
  this row alone, so **Location not available** and **Last tracker update 2 min ago** never disagree.
An earlier reading of the same session can be shown as **Last known location**; nothing is written to disk, so a
restart never invents a position.

## The car on the map

The marker is a small top view of the car in the chosen paint colour (`frontend/images/marker/`). It points where the
car goes: the tracker's `heading` when it has one (0 is ignored), otherwise the bearing between two positions at least
25 m apart, otherwise the last direction. A car that was already parked when the page opened takes its direction from
the last seven days of Home Assistant history (read once, only when there is no `heading`; kept in memory only). With
no direction at all it points north.

The marker uses the map element's `editableLocations` property with editing switched off. A Home Assistant release
without that property shows the standard tracker marker instead.

## Zones

Home Assistant's own zone resolution is used, and nothing here disagrees with it:

- **The tracker's state wins.** When the tracker reports a zone (Home Assistant writes the zone's key, e.g. `home` or
  `work`, into the state), that zone is used, even when the coordinates point somewhere else.
- **`not_home` is Home Assistant's own answer** (the car is outside every zone), so it is never turned into a zone by
  the coordinates: the marker is placed, the words stay **Away**. Only a state that names no zone and is not
  `not_home` — a place name written by another integration — is resolved from the coordinates. The coordinates never
  override an authoritative state.
- **Names and keys.** A zone is matched by its entity key (`zone.home` → `home`), by the key of its friendly name
  (`Casa` → `casa`, which is what Home Assistant writes after a rename) and by its name. A rename or a new icon is
  visible on the next state update; no reload is needed.
- **Overlapping zones:** the smallest radius that contains the point wins, then the entity id, so the answer is
  always the same. **Passive zones** never hide an active one; a passive zone answers only when no active zone
  contains the point.
- **Radius and accuracy:** a zone's own `radius` is used (100 m when it is absent). GPS accuracy is reported as it
  comes; it is never used to widen or shrink a zone, and it is never invented.
- No reverse geocoding: no street, city or place name is ever produced.

## The map

The map is Home Assistant's own map element, **`ha-map`**, used directly. The Lovelace Map Card is only a frame
around that element; the card uses the element itself, so the map is a surface and never a card inside the card. The
element draws the tiles, the marker, the GPS accuracy circle, the zoom controls and the attribution, and it takes the
theme from Home Assistant itself (`themeMode: "auto"`), so a theme change never rebuilds the map. No trail of past
positions is drawn (the one history read for the car's direction is described above).

The element is created on demand. Its properties are detected, not assumed: `entities` (the HaMapEntity list of
2025.12 and later) or `nodes` (older releases), and `hass` only where the element still takes it. `zoom` is the
vehicle zoom, `autoFit` is off (one fit when the map loads, and a later status update never resets the zoom or pan you
set by hand), and `fitZones` is off so an unrelated zone never moves the view.

The one thing the element cannot do is import itself. `window.loadCardHelpers()` →
`createCardElement({ type: "map", … })` is the documented way to make the frontend load the map module, and that
import is what registers `ha-map`; the created card is thrown away and the element is used. A user who has never
opened a map card or the Map dashboard therefore still gets a real map. If the page offers a card element that cannot
be driven on its own, that card is the fallback: its frame is removed with Home Assistant's own card variables
(`--ha-card-border-width`, `--ha-card-border-radius`, `--ha-card-box-shadow`, `--ha-card-background`), never by
touching its shadow DOM.

A card can be built before the map module is imported, so one early look is not "no map". When neither the element
nor the card loader is on the page yet, the request is repeated a few times with a short, growing wait (about 1.6 s in
all), and a loader that was absent or failed is looked up again instead of being remembered. Each attempt waits up to
8 s for its answer: the map card is a separate download, and a module that answers slowly must not lose a map that is
already on its way. A page where nothing can draw a map still answers at once, so it still fails at once. A wait longer than a moment shows **Loading…** in the map box. Only when the waits are over does the
box say **Map unavailable**, once, on a neutral surface; the rest of the feature keeps working, and leaving Map View
and coming back starts a fresh attempt. **Map shows your home zone** is never printed over a map that is not there.

The theme, the translations, the states and the connection come from Home Assistant's own contexts, which every
Home Assistant page provides — a dashboard, a custom panel and the Control Center all have them. Nothing here reads
Leaflet or MapLibre and no map library of its own is loaded.

What a page can *load* is a different matter. In Home Assistant 2026.12 the frontend sets `window.loadCardHelpers`
only when a dashboard panel has loaded, and `ha-map` is imported only by the map card, the Map panel, the person
details and Settings → General. A custom panel page (the Deepal Card page, the Companion panel) opened as the first
page of a browser session therefore has neither, and the map box says **Map unavailable**; after any dashboard or
other map-bearing Home Assistant screen has loaded in that session, the same page draws its map. Home Assistant's
frontend development branch sets the card helpers on every page, which removes this limit.

When the box says **Map unavailable**, the owner can turn on one line per step in the browser console with
`window.__DEEPAL_MAP_DEBUG = true` (set it, then leave and reopen Map View) or with `?map_debug=1` in the page
address. Each line names the card loader, the `ha-map` element, the result of the attempt and the box state
(`data-map`). It is off by default, writes no browser state, and carries no coordinate, entity state or token.

A map is created once per host and kept while its tracker stays the same. A creation that finishes after the host
was closed, emptied or switched to another tracker is thrown away (each host has a generation), so a closed window
never keeps a map and never leaves a listener behind. The map is dropped when the section collapses, the window
closes or the card is removed; the drop empties the entity list first, then removes the element, so the marker, the
accuracy circle and the tile listeners go with it. Normal status updates only write text: they do not touch the map
element, so zoom and pan you set by hand are kept.

Every surface uses this one adapter: the Ambient map, the Location strip, the Hero map, the shared window and the
Control Center sheet. The map fills its box and keeps its attribution and its controls. In the shared window the map
is the whole surface: one compact header floats at the top, one line of information at the bottom, and the bottom
edge stays free for the map's own controls and required attribution. The gradients use the card's own surface colour,
so a light theme gets a light fade and a dark theme a dark one, never a fixed black band.

## Appearance Studio preview

The Studio's **Preview state** list has five synthetic Vehicle Location states: **Home**, **Work**, **Custom zone**,
**Away** and **Unknown**. They build a synthetic tracker and zones inside the preview's own copy of the states, so
the preview works while the real tracker is unknown. The preview's configuration points at that synthetic entity; the
saved configuration is untouched, and leaving a synthetic state puts the preview back.

The preview uses the placeholder labelled **Map preview** instead of the native map: a synthetic position must not
request map tiles for a place the car is not at. Everything else — all three modes, section and Quick Action order,
the window, the light and dark theme — is the real card.

## Control Center widget

The Control Center has an optional **Map and trips** widget: the zone name and icon, whether the car is inside a
Home Assistant zone, the last reported location and a row that opens the same Vehicle Location window (the shared
window is mounted in the Control Center's own sheet, without its own header). It is on the shared model and the
shared map adapter — there is no second model, no second map and no separate settings page.

The widget appears only when the saved card configuration enables Vehicle Location. Its place in the widget order is
saved like any other widget, so turning the feature off and on again keeps the position; a profile that never turned
it on shows exactly the Overview it had before.

## Privacy

- Only your own Home Assistant state is read. No telemetry, no analytics, no geocoding service and no Companion server.
- Coordinates and zone names are never logged, never exported in diagnostics or support bundles and never sent in a
  request from this feature. They stay in the browser and disappear when the card is removed.
- **Native map tiles are not offline.** Like every Home Assistant map, the map card asks the tile provider configured
  in your Home Assistant (OpenStreetMap by default) for the map pictures around the visible area, so the browser
  contacts that server and the map provider can see the approximate area shown. No API key is involved. If you do not
  want that, keep the feature off.
- The feature adds no polling, no vehicle command and stores no location history (one in-memory read of the recorder
  for the direction of a parked car).

## Known limitations

- The Embedded map and the window both exist at the same time only while the window is open; the map instance in the
  window is separate from the section's map.
- **Center vehicle** rebuilds the map at the default zoom: the native element offers no stable "fit to the marker"
  call. Zoom and pan you set by hand are kept during normal status updates.
- In the Appearance Studio preview the map is a labelled placeholder, not a live map (see above).
- The Control Center widget shows the zone and opens the map; it does not embed a second map.
- No trip history, geofence or parking detection.
- Long translated labels wrap; the section header and the window never truncate a zone name.

## Evidence

Captured in this round (`screenshots/loc-*`, gitignored): the vehicle view with the new toolbar button, the Hero map
for Home, Away and a long zone name, the Hero map with the home stand-in, the Ambient map for a fix and for the home
stand-in, the Location strip closed and open, the Popup Quick Action, the shared window on a phone and on a desktop,
the Appearance Studio synthetic preview, and the Control Center widget. Not captured here: the Appearance Studio
settings screens, the Section Order and Control Buttons Order lists — they live in the panel's settings widget,
which needs the panel's own backend context.

They were taken from the built card in a local headless browser with a synthetic Home Assistant and a
**stubbed map element** (`hai-map-card` replaced by a labelled mock): they show the real card, section, window,
Studio preview and Control Center markup and styling, not the real Home Assistant map or real tiles.
The adapter path is real in those runs — the card asks `window.loadCardHelpers()` and mounts what it returns — but the
element it receives is a mock. Runtime behaviour against a real Home Assistant (real `hui-map-card`, real tiles,
real zones, the owner's own tracker, iOS safe areas) is pending real-device acceptance.
