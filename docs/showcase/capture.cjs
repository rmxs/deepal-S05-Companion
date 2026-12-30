/* Screenshots of the real built card and Control Center for the feature showcase.
   Runs through the browser test harness, which serves the built frontend and a mocked Home Assistant:

     node docs/showcase/build.cjs capture

   MDI_DIR   folder of an unpacked @mdi/js package (holds mdi.js), so the Home Assistant icons are drawn.
   SHOTS     output folder (default: <temp>/deepal-showcase).
   ONLY      comma-separated shot names, to redo just those. */
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const nav = require('../../tests/cc_nav.cjs');
const OUT = process.env.SHOTS || path.join(os.tmpdir(), 'deepal-showcase');
const PHONE = { width: 390, height: 844 }; /* every picture is taken at the size of a phone */
const SHEETS = ['energy', 'sessions', 'battery-history', 'charge', 'plan', 'schedules', 'comfort', 'alerts', 'quiet', 'maintenance', 'activity', 'diagnostics', 'card', 'tariffs', 'fuel', 'charger-setup', 'protection', 'data'];

function icons() {
  const dir = process.env.MDI_DIR;
  if (!dir) { console.warn('MDI_DIR not set: icons are drawn as placeholders, do not publish these shots.'); return {}; }
  /* @mdi/js is a list of "export var mdiName = 'path'" lines; read them as data rather than running the package. */
  const text = fs.readFileSync(path.join(dir, 'mdi.js'), 'utf8'), map = {};
  for (const [, name, d] of text.matchAll(/\bmdi([A-Z0-9]\w*)\s*=\s*["']([^"']+)["']/g)) {
    /* Icon names join digits both ways ("numeric-1", "ev-plug-type2"), so both spellings are kept. */
    const words = name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z])([A-Z][a-z])/g, '$1-$2').toLowerCase();
    map['mdi:' + words] = d;
    map['mdi:' + words.replace(/([a-z])([0-9])/g, '$1-$2')] = d;
  }
  return map;
}

module.exports = async page => {
  fs.mkdirSync(OUT, { recursive: true });
  const only = (process.env.ONLY || '').split(',').filter(Boolean);
  const wanted = name => !only.length || only.includes(name);
  const missing = new Set();
  await page.exposeFunction('__missingIcon', name => missing.add(name));
  await page.evaluate(map => {
    window.__mdi = map;
    customElements.define('ha-icon', class extends HTMLElement {
      static get observedAttributes() { return ['icon']; }
      connectedCallback() {
        if (Object.prototype.hasOwnProperty.call(this, 'icon')) { const v = this.icon; delete this.icon; this.icon = v; }
        this.draw();
      }
      attributeChangedCallback() { this.draw(); }
      set icon(v) { this._icon = v; this.draw(); }
      get icon() { return this._icon || this.getAttribute('icon'); }
      draw() {
        const name = this.icon; if (!name) return;
        const d = window.__mdi[name];
        if (!d && Object.keys(window.__mdi).length) window.__missingIcon(name);
        const root = this.shadowRoot || this.attachShadow({ mode: 'open' });
        root.innerHTML = '<style>:host{display:inline-flex;width:var(--mdc-icon-size,24px);height:var(--mdc-icon-size,24px);vertical-align:middle;flex:none}svg{width:100%;height:100%;fill:currentColor}</style><svg viewBox="0 0 24 24">' + (d ? '<path d="' + d + '"/>' : '<circle cx="12" cy="12" r="7"/>') + '</svg>';
      }
    });
    document.body.style.fontFamily = "Roboto,'Segoe UI',system-ui,sans-serif";
  }, icons());

  await page.addScriptTag({ path: path.join(__dirname, 'data.js') });
  await page.evaluate(async view => {
    window.showcaseMaintenance = view;
    window.showcaseData();
    window.testHass.config = { ...window.testHass.config, currency: 'EUR', time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    window.common.powertrain = 'phev';
  }, JSON.parse(fs.readFileSync(path.join(__dirname, '../../tests/fixtures/maintenance_contract.json'), 'utf8')).on_track.view);

  /* Device scale and locale come from preload.cjs, so shots are sharp and dates and times read the same way. */
  const snap = async (name, clip) => {
    await page.evaluate(() => { let el = document.activeElement; while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement; el?.blur?.(); }); /* no focus ring */
    /* the two status lines of the card fade into each other: wait until one of them stands still */
    await page.waitForFunction(() => {
      const lines = [...(document.getElementById('mobile')?.shadowRoot?.querySelectorAll('.s.rl .rf') || [])].map(el => getComputedStyle(el));
      return !lines.length || lines.filter(c => Number(c.opacity) > 0.01).length === 1 && lines.some(c => Number(c.opacity) === 1 && /^(none|blur\(0px\))$/.test(c.filter));
    }, null, { timeout: 12000, polling: 50 }).catch(() => console.warn('status text still moving', name));
    const view = page.viewportSize(), size = clip || { x: 0, y: 0, ...view };
    await page.screenshot({ path: path.join(OUT, name + '.png'), ...(clip ? { clip } : {}) });
    console.log('shot', name, Math.round(size.width) + 'x' + Math.round(size.height));
  };
  const settle = () => page.waitForTimeout(700);
  /* The Energy windows open on this week: the calendar button shows the choices. */
  const wholeMonth = async () => {
    const veil = page.locator('deepal-companion-panel .cc-veil');
    await veil.locator('[data-eact="choose"]').first().click(); await page.waitForTimeout(500);
    await veil.locator('[data-eact="period"][data-value="month"]').first().click(); await page.waitForTimeout(1500);
  };

  /* --- The Control Center, desktop and phone --- */
  for (const [device, view] of [['phone', PHONE]]) {
    await page.setViewportSize(view);
    await page.evaluate(async () => {
      document.querySelector('#cards').style.display = 'none';
      document.querySelector('#panel').style.display = '';
      const panel = document.querySelector('deepal-companion-panel'); panel.render(); await panel.mount();
    });
    await nav.ready(page);
    await page.waitForTimeout(2500);
    if (wanted(device + '-overview')) await snap(device + '-overview');
    if (wanted(device + '-settings')) { await nav.go(page, 'settings'); await settle(); await snap(device + '-settings'); await nav.go(page, 'overview'); }
    for (const kind of SHEETS) {
      const name = device + '-' + kind;
      if (!wanted(name)) continue;
      try {
        await nav.open(page, kind);
        await page.waitForTimeout(1500);
        if (kind === 'energy' || kind === 'fuel') await wholeMonth();
        await snap(name);
        if (kind === 'energy') { await page.mouse.move(195, 600); await page.mouse.wheel(0, 2000); await page.waitForTimeout(700); await snap(name + '-more'); }
        await nav.close(page);
      } catch (error) { console.warn('skipped', name, error.message.split('\n')[0]); }
    }
    if (wanted(device + '-live')) {
      await nav.open(page, 'alerts'); await page.waitForTimeout(1200);
      await page.locator('deepal-companion-panel .cc-veil').getByText('Live notifications', { exact: true }).first().click();
      await page.waitForTimeout(1500); await page.mouse.move(page.viewportSize().width / 2, page.viewportSize().height / 2); await page.mouse.wheel(0, -64); await page.waitForTimeout(600); await snap(device + '-live'); await nav.close(page);
    }
  }

  /* The saved curve of one session, opened from the sessions list. */
  if (wanted('pop-curve')) {
    await page.setViewportSize(PHONE);
    await page.evaluate(() => { document.querySelector('#cards').style.display = 'none'; document.querySelector('#panel').style.display = ''; });
    await nav.open(page, 'sessions'); await page.waitForTimeout(2000);
    await page.locator('deepal-companion-panel [data-action="view-curve"]').first().click();
    await page.waitForTimeout(2500); await snap('pop-curve');
    await page.keyboard.press('Escape'); await page.waitForTimeout(500); await nav.close(page);
  }

  /* --- The vehicle card on a phone-sized screen: the card, its pop-ups, colours and themes --- */
  await page.setViewportSize({ width: 390, height: 844 });
  const showCard = async (patch = {}, setup) => {
    await page.keyboard.press('Escape');
    await page.evaluate(({ patch }) => {
      document.querySelector('#panel').style.display = 'none';
      const cards = document.querySelector('#cards');
      Object.assign(cards.style, { display: 'block', width: '390px', padding: '0' });
      for (const id of ['tablet', 'energy']) document.getElementById(id)?.remove();
      document.getElementById('mobile')?.remove();
      window.views.mobile = { car_color: 'black', hero_style: 'carview', car_costume: 'none', ...patch }; /* no costume, so the pictures fit every season */
      const card = document.createElement('deepal-companion-card'); card.id = 'mobile';
      card.setConfig({ type: 'custom:deepal-companion-card', vehicle_id: 'car', view_id: 'mobile' });
      cards.append(card); card.hass = window.testHass;
    }, { patch });
    await page.waitForFunction(() => document.getElementById('mobile')?._built);
    if (setup) await page.evaluate(setup);
    await page.waitForTimeout(1800);
  };
  const cardShot = async name => snap(name, await page.locator('#mobile').boundingBox());
  const variants = {
    card: {}, 'card-blue': { car_color: 'blue' }, 'card-white': { car_color: 'white', hero_sky: 'morning' }, 'card-silver': { car_color: 'silver', hero_sky: 'evening' },
    'card-night': { car_color: 'grey', hero_sky: 'night' }, 'card-neon': { car_color: 'white', hero_sky: 'neon-night' }, 'card-top': { car_color: 'blue', hero_view: 'top' }, 'card-violet': { accent_color: 'violet' }, 'card-layout': { button_layout: 'swipe' },
  };
  for (const [name, patch] of Object.entries(variants)) if (wanted(name)) { await showCard(patch); await cardShot(name); }

  if (wanted('phone-vehicle')) { await showCard({ car_color: 'white', hero_sky: 'evening', location_on: true, location_mode: 'trips' }); await snap('phone-vehicle'); }

  const popups = {
    'pop-climate': card => card.getByText('Temperature', { exact: true }),
    'pop-range': card => card.getByText('total range'),
    'pop-energy': card => card.getByText('Energy', { exact: true }),
    'pop-odometer': card => card.getByText('Odometer', { exact: true }),
    'pop-seats': card => card.getByText('Temperature', { exact: true }),
    'pop-confirm': card => card.getByText('Locked', { exact: true }).last(),
  };
  for (const [name, flag, patch] of [['pop-departure', '_depSheet', {}], ['pop-trips', '_tripSheet', { location_on: true, location_mode: 'trips' }]]) {
    if (!wanted(name)) continue;
    await showCard(patch);
    await page.evaluate(flag => { const card = document.getElementById('mobile'); card[flag] = true; card._force(); }, flag);
    await page.waitForTimeout(2500);
    if (name === 'pop-departure') console.log('departure', await page.evaluate(() => [...document.getElementById('mobile').shadowRoot.querySelectorAll('#box [data-dp]')].map(el => el.dataset.dp + '=' + (el.dataset.v ?? '')).join(' ')));
    await snap(name);
  }
  if (wanted('card-reminder')) { /* a finished charge that has no price yet */
    await page.evaluate(() => { const e = Date.now() - 36e5; window.promptFixture = { id: 'showcase-prompt', s: e - 255 * 6e4 + 1234, e, from: 34, to: 79, gain: 45, kwh: 14.2, live: false }; });
    await showCard(); await cardShot('card-reminder');
    await page.evaluate(() => { window.promptFixture = null; });
  }
  if (wanted('card-custom')) {
    await page.evaluate(() => {
      const states = window.testHass.states, stamp = new Date().toISOString();
      const put = (id, state, attributes) => { states[id] = { entity_id: id, state, attributes, last_changed: stamp, last_updated: stamp }; };
      put('sensor.garage_temperature', '16.5', { unit_of_measurement: '°C', friendly_name: 'Garage' });
      put('sensor.wallbox_power', '0.0', { unit_of_measurement: 'kW', friendly_name: 'Wallbox power' });
    });
    await showCard({ info: [], info_custom: [{ entity: 'sensor.garage_temperature', label: 'Garage', icon: 'thermo' }, { entity: 'switch.wallbox', label: 'Wallbox', icon: 'poweron' }, { entity: 'sensor.wallbox_power', label: 'Charger', icon: 'bolt' }] });
    await cardShot('card-custom');
  }
  if (wanted('car-layers')) { /* the exact layers, in the order the card stacks them, for the hero */
    await showCard({ car_color: 'white' });
    const layers = await page.evaluate(() => {
      const found = [], root = document.getElementById('mobile').shadowRoot;
      for (const el of root.querySelectorAll('img[data-n]') /* not the reflection or the number plate, they are cut pieces of the base */) {
        const style = getComputedStyle(el), src = el.getAttribute('src') || el.getAttribute('href') || (style.backgroundImage.match(/url\("([^"]+)"/) || [])[1] || '';
        if (src.includes('/images/iso/') && style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0.5) found.push(src.split('/images/iso/')[1].split('?')[0]);
      }
      return found;
    });
    fs.writeFileSync(path.join(OUT, 'car-layers.json'), JSON.stringify(layers));
    console.log('layers', layers.join(' '));
  }
  if (wanted('card-more')) { /* the chevron under the buttons opens every other control */
    await showCard();
    const label = await page.locator('#mobile').getByText('Closed', { exact: true }).last().boundingBox();
    await page.mouse.click(195, label.y + label.height + 16); await page.waitForTimeout(1500); await cardShot('card-more');
  }
  for (const [name, target] of Object.entries(popups)) {
    if (!wanted(name)) continue;
    try {
      await showCard();
      if (name === 'pop-confirm') { /* the button sits above its label */
        const label = await target(page.locator('#mobile')).boundingBox();
        await page.mouse.click(label.x + label.width / 2, label.y - 30);
      } else await target(page.locator('#mobile')).click({ timeout: 5000 });
      await page.waitForTimeout(1800);
      if (name === 'pop-seats') { await page.locator('#mobile [data-vv="seats"]').click(); await page.waitForTimeout(1500); }
      await snap(name);
    } catch (error) { console.warn('skipped', name, error.message.split(String.fromCharCode(10))[0]); }
  }

  /* Vehicle states: low tyre pressure, and charging with the liquid gauge. */
  const vehicle = changes => page.evaluate(changes => {
    const states = window.testHass.states, charging = changes['binary_sensor.s05_charging'] === 'on', since = Date.now() - 135 * 6e4;
    window.showcaseCharging = charging ? { since, soc: Number(changes['sensor.s05_battery_level']) } : null;
    const stamp = new Date(charging ? since : Date.now()).toISOString();
    for (const [id, value] of Object.entries(changes)) if (states[id]) states[id] = { ...states[id], state: String(value), last_changed: stamp };
    window.testHass = { ...window.testHass, states };
  }, changes);
  if (wanted('card-tyres')) {
    await vehicle({ 'sensor.s05_front_left_tire_pressure': 1.8, 'binary_sensor.s05_front_left_tire_alarm': 'on' });
    await showCard(); await cardShot('card-tyres');
    const box = await page.locator('#mobile').boundingBox(); /* the diagnostics button, top right of the picture */
    await page.mouse.click(box.x + box.width - 24, box.y + 40); await page.waitForTimeout(1800); await snap('pop-warnings');
    await vehicle({ 'sensor.s05_front_left_tire_pressure': 2.95, 'binary_sensor.s05_front_left_tire_alarm': 'off' });
  }
  if (wanted('card-charging')) {
    await vehicle({ 'binary_sensor.s05_charger_plugged': 'on', 'binary_sensor.s05_charging': 'on', 'sensor.s05_ac_charge_current': 16, 'sensor.s05_battery_level': 76, 'sensor.s05_remaining_charge_time_h_mm': '2:05' });
    await showCard(); await cardShot('card-charging');
    await vehicle({ 'binary_sensor.s05_charger_plugged': 'off', 'binary_sensor.s05_charging': 'off', 'sensor.s05_ac_charge_current': 0, 'sensor.s05_battery_level': 79 });
  }

  /* The liquid gauge while charging: one still on the card, and frames of the real animation, stepped by its own clock. */
  if (wanted('card-liquid') || wanted('gauge-frames')) {
    await vehicle({ 'binary_sensor.s05_charger_plugged': 'on', 'binary_sensor.s05_charging': 'on', 'sensor.s05_ac_charge_current': 16, 'sensor.s05_battery_level': 76, 'sensor.s05_remaining_charge_time_h_mm': '2:05' });
    await showCard({ energy_ui: 'liquid', hidden: ['charge', 'costs', 'curve'] });
    if (wanted('card-liquid')) await cardShot('card-liquid');
    /* The Energy tile on its own at twice the zoom, so it stays sharp when shown large. */
    await page.setViewportSize({ width: 900, height: 1500 });
    await page.evaluate(() => { document.querySelector('#cards').style.zoom = '2'; });
    await page.waitForTimeout(1500);
    if (wanted('card-liquid')) await snap('tile-liquid', await page.locator('#mobile .t2.batt').boundingBox());
    if (wanted('gauge-frames')) {
      const FRAMES = 48, dir = path.join(OUT, 'gauge-frames');
      fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
      /* Pause every animation inside the tile and return the longest wave period. */
      const period = await page.evaluate(() => {
        const list = document.getElementById('mobile').shadowRoot.querySelector('.lq').getAnimations({ subtree: true }).filter(a => a.animationName);
        window.__waves = list; list.forEach(a => a.pause());
        const waves = list.filter(a => /w/i.test(a.animationName)).map(a => Number(a.effect.getComputedTiming().duration));
        return Math.max(...(waves.length ? waves : [4000]));
      });
      const tile = await page.locator('#mobile .t2.batt').boundingBox();
      for (let i = 0; i < FRAMES; i++) {
        await page.evaluate(t => window.__waves.forEach(a => { a.currentTime = t; }), 20000 + period * i / FRAMES);
        await page.screenshot({ path: path.join(dir, String(i).padStart(3, '0') + '.png'), clip: tile });
      }
      fs.writeFileSync(path.join(dir, 'frames.json'), JSON.stringify({ delay: Math.round(period / FRAMES), period }));
      console.log('shot gauge-frames', FRAMES, 'period', period);
    }
    await page.evaluate(() => { document.querySelector('#cards').style.zoom = ''; });
    await page.setViewportSize({ width: 390, height: 844 });
    await vehicle({ 'binary_sensor.s05_charger_plugged': 'off', 'binary_sensor.s05_charging': 'off', 'sensor.s05_ac_charge_current': 0, 'sensor.s05_battery_level': 79 });
  }

  if (wanted('card-light')) {
    await page.evaluate(() => { for (const [k, v] of Object.entries({ '--card-background-color': '#ffffff', '--primary-background-color': '#f3f4f6', '--primary-text-color': '#16181b', '--secondary-text-color': '#5f6670', '--divider-color': '#dfe2e6' })) document.body.style.setProperty(k, v); document.body.style.background = '#f3f4f6'; document.body.style.color = '#16181b'; window.testHass.themes = { darkMode: false }; });
    await showCard(); await cardShot('card-light');
  }
  if (wanted('card-valet')) { /* Valet active: the sign on its post beside the car, and the Valet line under the buttons */
    await showCard({ car_color: 'white', hero_sky: 'evening' });
    await page.evaluate(() => {
      const t = Math.floor(Date.now() / 1000);
      window.pageMocks = { ...window.pageMocks, valet_get: () => ({ revision: 5, settings: { unlock: true, openings: true, distance: true, distance_km: 3, battery: false }, notify: { enabled: true, phones: 1 }, now: t, last: null,
        active: { id: 'showcase-valet', start: t - 10500, phase: 'guarding', parked_at: t - 10020, duration: 10500, distance: 2.3, unit: 'km', distance_partial: false, battery: 76, battery_start: 78, notifications: 2, incidents: 2, last_event: { kind: 'door_open', role: 'door_fl', time: t - 3600 }, last_signal: t - 300, locked: true, unlocked: false } }) };
    });
    await showCard({ car_color: 'white', hero_sky: 'evening' }); /* again, so the card reads the Valet state on its first load */
    await page.waitForTimeout(1500);
    await cardShot('card-valet');
  }
  fs.writeFileSync(path.join(OUT, 'missing-icons.json'), JSON.stringify([...missing].sort()));
  if (missing.size) console.warn('missing icons:', [...missing].join(' '));
  console.log('output', OUT);
};
