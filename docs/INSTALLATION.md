# Installation

[README](../README.md) · [User guide](USAGE.md)

## Before you start

1. Install and configure [**Deepal Alternative**](https://github.com/Sunek0/ha-deepal-alternative) **v1.9.0 or newer** ([release](https://github.com/Sunek0/ha-deepal-alternative/releases/tag/v1.9.0)) in Home Assistant. Older versions miss entities that some card functions, such as the Charge plan, need.
2. Confirm that your vehicle’s battery sensor and other entities appear in **Settings → Devices & services**.
3. Sign in to Home Assistant as an administrator.

## Install through Marketplace — Home Assistant 2026.11+

1. Open **Settings → Marketplace** as an administrator.
2. Select **Add from link** at the top right.
3. Enter `https://github.com/rmxs/deepal-S05-Companion` and select **Add**.
4. Connect GitHub when prompted. If a content type is requested, choose **Integration**.
5. Open **Deepal Companion** and select **Install**.
6. Restart if Home Assistant asks you to, then continue with **Set up your vehicle** below.

[Official Marketplace instructions](https://www.home-assistant.io/integrations/marketplace/#custom-repositories).

## Install through HACS — earlier supported versions

1. Open **HACS → ⋮ → Custom repositories**.
2. Add `https://github.com/rmxs/deepal-S05-Companion` as an **Integration**.
3. Find **Deepal Companion** and choose **Download**.
4. Restart Home Assistant, then continue below.

## Set up your vehicle

1. Open **Settings → Devices & services → Add integration**.
2. Search for **Deepal Companion**.
3. Select the detected vehicle if a list appears.
4. Confirm its name and detected **Electric / Plug-in hybrid** type.
5. Choose paint colour and wheels, then complete setup.
6. Open **Deepal Companion** in the sidebar.

Car colour and wheels can be changed later in **Settings → Card & appearance → Vehicle**, and the vehicle type there too. With **Automatic**, a car with fuel sensors is a hybrid and any other car is electric; Electric hides all fuel items (see [Vehicle type](SETTINGS.md#vehicle-type)). Hybrid full-tank range defaults to **940 km**. Fuel percentage and litres come from the vehicle’s fuel-level and fuel-volume sensors; no tank capacity is required.

## Add the card to a dashboard

1. Open **Deepal Companion → Settings → Card & appearance**.
2. Select the card profile you want to use.
3. Choose **Add to dashboard** (also at the bottom of **Settings**).
4. Select the destination dashboard and view, then confirm.
5. Open that dashboard and check the card.

You can also use **Dashboard → Edit → Add card → Deepal Companion**, then select the vehicle and profile in the visual editor.

## Manual installation

1. Download the project’s release archive.
2. Extract it and find `custom_components/deepal_companion`.
3. Copy that folder into Home Assistant’s `/config/custom_components/` directory.
4. Check that `/config/custom_components/deepal_companion/manifest.json` exists.
5. Restart Home Assistant.
6. Follow **Set up your vehicle** above.

The card is bundled and registered by Companion. A separate frontend download or Lovelace resource entry is not required.

## Update Companion
**Updating from 2.1.5 to 2.2.0:** install the update, restart Home Assistant and reload the page (steps below). Everything you saved is kept, and the database keeps its format. The car picture now wears a costume for the season; to turn it off, choose **No costume** under **Card & appearance → Appearance → Costume (Car View)**.

**Updating from 2.1.4:** install the update, restart Home Assistant and reload the page (steps below). Everything you saved is kept and the database keeps its format. Since 2.1.5, if the odometer of your car counts miles in Home Assistant, Companion shows miles by itself.

**Updating from 2.1.3 or earlier:** install the update, restart Home Assistant and reload the page (steps below). Your card profiles, settings, charging sessions, history, maintenance records and notification rules are kept, and so are choices you saved earlier, such as Card margins and Popup margins. Since 2.1.4 the Companion database is upgraded, and an older version cannot open it: make a Home Assistant backup first if you may want to go back. A card that used the **Modern Cockpit** design now shows the usual layout of its profile. You do not need to remove the integration, clear all browser data or touch the database.


**Upgrading to 2.1.0 from 2.0.0 or a 2.0.1 beta:** make a backup first (see **Back up your data** below and take a Home Assistant backup). 2.1.0 uses database version 3, which 2.0.0 and the betas before 2.0.1-b6 cannot open, so going back to them needs that backup. Your settings, card profiles, charges, refuellings, maintenance records and notification rules are kept. The separate Companion pages are replaced by the Control Center; old links and dashboard cards keep working.

1. Install the update from **Settings → Marketplace → Deepal Companion**. On earlier versions, use **HACS → Deepal Companion**.
2. Restart Home Assistant.
3. Fully reload the browser or reopen the Home Assistant app.
4. Open Companion and check your card and notifications.

On every start Companion brings its own Lovelace resource (`/deepal_companion/frontend/loader.js`, or a direct `companion-card.js` entry) up to the installed version and revision, without removing anything. Other resources are never touched, and a YAML-managed resource list stays as you wrote it. After an update, reload the browser page once so it loads the new files.

For manual updates, replace the `deepal_companion` component folder with the new release, then follow steps 2–4.

## Back up your data

1. Open **Deepal Companion → Settings → Data management**.
2. Choose **Database backup** (administrators). It writes a copy of the database next to it on the Home Assistant server.
3. Copy that file somewhere safe.
4. Use **Export JSON** if you also want a readable copy of the archive.

Keep Home Assistant backups as well. Companion’s archive is stored in `/config/.storage/deepal_companion.sqlite`.
