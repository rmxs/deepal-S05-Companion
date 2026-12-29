/* Live notifications (charging, climate, left open or unlocked): the defaults, the options of each kind and the icon list.
   The pages are drawn by companion-alert-center.js; the saved settings live in the notification settings. */
const OPEN_ITEMS = ['front_left_door', 'front_right_door', 'rear_left_door', 'rear_right_door', 'front_left_window', 'front_right_window', 'rear_left_window', 'rear_right_window', 'hood', 'trunk'];
const LOOK = {title: '', icon: '', color: '', url: ''};

// Match the adjacent old-data control while keeping both selected text lines visible.
export async function alignNavigationField(picker){
  const visit=async(node,depth=0)=>{
    if(depth>10||!picker.isConnected)return;
    if(node.localName.includes("-"))await customElements.whenDefined(node.localName);
    await node.updateComplete;
    const root=node.shadowRoot;if(!root)return;
    if(!root.querySelector('[data-navigation-alignment]')){
      const style=document.createElement('style');style.dataset.navigationAlignment='';
      style.textContent='.field,.trigger,.mdc-text-field,.mdc-text-field__affix{align-items:center!important}.field,.mdc-text-field{box-sizing:border-box;height:var(--notification-navigation-height,60px)!important;min-height:var(--notification-navigation-height,60px)!important;max-height:none!important}.trigger{display:flex!important;align-items:center!important;height:100%!important;box-sizing:border-box}.content,.text{justify-content:center!important;min-width:0}.primary,.secondary{line-height:18px!important}.content{padding-top:0!important;padding-bottom:0!important}ha-combo-box-item{align-self:center;--ha-combo-box-item-min-height:var(--notification-navigation-height,60px);--ha-combo-box-item-two-line-min-height:var(--notification-navigation-height,60px)}ha-icon,ha-svg-icon,ha-icon-button,.clear-button,.toggle-button{align-self:center!important;margin-top:0!important;margin-bottom:0!important}.mdc-text-field__input{padding-top:0!important}';
      root.append(style);
    }
    await Promise.all([...root.querySelectorAll('*')].filter(child=>child.localName.includes('-')).map(child=>visit(child,depth+1)));
  };
  await visit(picker);
}
export const LIVE_DEFAULTS = {
  climate: {enabled: false, devices: [], min_interval: 120, max_age: 1800, start_delay: 0, end_delay: 30, parked_after: 360, temp_step: 1, ready_margin: 1, show_target: true, show_outside: false, show_progress: true, show_timer: true, show_updated: false, turn_off_button: true, max_run: 0, only_parked: true, ...LOOK},
  open: {enabled: false, devices: [], min_interval: 30, max_age: 3600, start_delay: 300, end_delay: 10, parked_after: 360, items: OPEN_ITEMS, include_unlocked: true, only_parked: true, lock_button: true, max_shown: 4, show_count: true, show_timer: true, show_updated: false, ...LOOK},
};
const GROUPS = {doors: OPEN_ITEMS.slice(0, 4), windows: OPEN_ITEMS.slice(4, 8), hood: ['hood'], trunk: ['trunk']};
const sw = (key, label, desc, badge, s = 'show') => ({kind: 'switch', key, label, desc, badge, s});
const grp = (key, label, desc) => ({kind: 'group', key, label, desc, s: 'watch'});
const num = (key, label, desc, unit, scale, low, high) => ({kind: 'number', key, label, desc, unit, scale, low, high, s: 'timing'});
const KINDS = {
  charging: {name: 'Live charging', icon: 'mdi:lightning-bolt-circle', sub: 'Battery and time left while charging', info: 'Shows the battery level and time left on the Lock Screen while the car charges.',
    presets: ['mdi:lightning-bolt-circle', 'mdi:ev-station', 'mdi:battery-charging', 'mdi:power-plug'],
    rows: [sw('show_timer', 'Show time remaining', 'Time left until the charge finishes'), num('min_interval', 'Update at most every', 'Shortest time between Lock Screen updates', 'min', 60, 1, 60), num('battery_step', 'Update every', 'Refresh when the battery changes by this much', '%', 1, 1, 20)]},
  climate: {name: 'Live climate', icon: 'mdi:fan', sub: 'Cabin temperature while the climate is on', info: 'Shown while the climate is on, with the cabin temperature against the target.',
    presets: ['mdi:fan', 'mdi:air-conditioner', 'mdi:thermometer-lines', 'mdi:snowflake'],
    rows: [sw('only_parked', 'Only when the car is parked', 'Nothing while driving', null, 'watch'), sw('show_target', 'Show target temperature', 'The temperature the climate is heading to'), sw('show_outside', 'Show outside temperature', 'Outdoor reading next to the cabin value'), sw('show_progress', 'Show progress bar', 'How close the cabin is to the target'), sw('show_timer', 'Show running time', 'How long the climate has been on'),
      sw('turn_off_button', '“Turn off” button', 'Stop the climate from the notification', 'Android only'), num('min_interval', 'Update at most every', 'Shortest time between Lock Screen updates', 'min', 60, 1, 60),
      num('parked_after', 'Count as parked after', 'Time stopped before the car counts as parked', 'min', 60, 1, 60), num('start_delay', 'Wait before showing', 'Skip short runs by waiting first', 'min', 60, 0, 10)]},
  open: {name: 'Left open or unlocked', icon: 'mdi:car-door-lock-open', sub: 'Open doors, windows and an unlocked car', info: 'One notification lists what is open or unlocked. Items drop off as they close; it disappears when all is secure.',
    presets: ['mdi:car-door-lock-open', 'mdi:lock-open-variant-outline', 'mdi:window-open', 'mdi:shield-lock'],
    rows: [grp('doors', 'Doors', 'All four doors'), grp('windows', 'Windows', 'All four windows'), grp('hood', 'Bonnet', 'The front bonnet'), grp('trunk', 'Trunk', 'The rear trunk'), sw('include_unlocked', 'Unlocked car', 'Also alert when the car is unlocked', null, 'watch'), sw('only_parked', 'Only when the car is parked', 'Nothing while driving', null, 'watch'),
      sw('show_count', 'Show item count', 'How many items are open'), sw('show_timer', 'Show time open', 'How long something has been open'), sw('lock_button', '“Lock vehicle” button', 'Lock the car from the notification', 'Android only'),
      num('parked_after', 'Count as parked after', 'Time stopped before the car counts as parked', 'min', 60, 1, 60), num('start_delay', 'Wait before showing', 'Time to close things before the alert', 'min', 60, 0, 60)]},
};
// Phones only show Material Design icons, so the choices are mdi: names (others are refused).
const ICONS = ['mdi:lightning-bolt-circle', 'mdi:ev-station', 'mdi:battery-charging', 'mdi:battery-charging-high', 'mdi:battery-charging-medium', 'mdi:battery-charging-low', 'mdi:battery-high', 'mdi:battery-alert', 'mdi:flash', 'mdi:flash-outline', 'mdi:lightning-bolt', 'mdi:power-plug', 'mdi:power-plug-outline', 'mdi:ev-plug-type2', 'mdi:fan', 'mdi:air-conditioner', 'mdi:thermometer', 'mdi:thermometer-lines', 'mdi:snowflake', 'mdi:weather-sunny', 'mdi:sun-thermometer', 'mdi:radiator', 'mdi:hvac', 'mdi:car', 'mdi:car-electric', 'mdi:car-side', 'mdi:car-door', 'mdi:car-door-lock', 'mdi:car-door-lock-open', 'mdi:car-key', 'mdi:car-off', 'mdi:car-battery', 'mdi:car-seat-heater', 'mdi:car-seat-cooler', 'mdi:car-emergency', 'mdi:lock', 'mdi:lock-open', 'mdi:lock-open-variant-outline', 'mdi:lock-alert', 'mdi:shield-car', 'mdi:shield-lock', 'mdi:garage-open', 'mdi:window-open', 'mdi:window-closed', 'mdi:alert', 'mdi:alert-circle', 'mdi:bell', 'mdi:bell-ring', 'mdi:information', 'mdi:check-circle', 'mdi:timer-outline', 'mdi:clock-outline', 'mdi:gauge', 'mdi:speedometer', 'mdi:engine', 'mdi:steering', 'mdi:wiper', 'mdi:car-wireless', 'mdi:broadcast', 'mdi:fire'];
/* The same definitions drive the native Alert Center live pages (one option list, one icon list). */
export {KINDS as LIVE_KINDS, ICONS as LIVE_ICONS, GROUPS as LIVE_GROUPS, OPEN_ITEMS as LIVE_OPEN_ITEMS};
