/* Shared navigation helpers for the Control Center browser tests.

   The Classic pages are gone: the panel mounts the Control Center (companion-control-center.js) and every editor is a
   sheet it opens. These helpers drive the real application the way its own controls do, so a migrated test keeps its
   functional assertions while entering through the interface a user actually has:

     go(page,'settings')  the Settings view (category grid) or 'overview'
     open(page,kind)      one sheet, e.g. 'alerts', 'sessions', 'activity', 'diagnostics', 'maintenance', 'tariffs',
                          'charger-setup', 'energy', 'fuel', 'plan', 'charge', 'schedules', 'data', 'card'
     studio(page, {collapsed})  Settings -> Card & appearance (profile section expanded unless collapsed), the one place that mounts the canonical settings widget
                          (panel.settings) and the real card preview (panel.preview)
     close(page)          closes the open sheet

   Nothing here is a stub: go/open call the Control Center's own navigation, and studio clicks the real
   "Card & appearance" category on the real Settings page. */
const PANEL = 'deepal-companion-panel';

/* Resolve the mounted Control Center element. The panel owns it inside its shadow root. */
function center(page) {
  return page.evaluateHandle(() => document.querySelector('deepal-companion-panel')?.shadowRoot?.querySelector('deepal-companion-control-center'));
}

async function ready(page) {
  await page.waitForFunction(() => {
    const panel = document.querySelector('deepal-companion-panel');
    return !!panel?.shadowRoot?.querySelector('deepal-companion-control-center');
  }, null, { timeout: 30000 });
}

/* 'overview' or 'settings' (the two primary destinations). */
async function go(page, view) {
  await ready(page);
  await page.evaluate(v => {
    const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
    center.go(v);
  }, view);
  await page.waitForFunction(v => {
    const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
    return center.view === v;
  }, view, { timeout: 15000 });
}

/* Open one sheet by its Control Center kind. Resolves once it is open and its body has rendered. */
async function open(page, kind) {
  await ready(page);
  await page.evaluate(async k => {
    const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
    await center.open(k);
  }, kind);
  await page.waitForFunction(k => {
    const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
    const veil = center.shadowRoot.querySelector('.cc-veil');
    return !!(center.sheetOpen && center.sheetKind === k && veil && !veil.hidden && veil.querySelector('.cc-sheet[data-kind="' + k + '"] .sh-body'));
  }, kind, { timeout: 30000 });
}

/* Settings -> Card & appearance. This is the only place the canonical settings widget is mounted, so it is where the
   settings tests run now. Waits for the widget, its config and the real preview. */
async function studio(page, options = {}) {
  await go(page, 'settings');
  await page.evaluate(() => {
    const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
    const button = center.shadowRoot.querySelector('[data-act="open:card"]');
    if (!button) throw Error('Card & appearance is not offered on the Settings page');
    button.click();
  });
  await page.waitForFunction(() => {
    const panel = document.querySelector('deepal-companion-panel');
    return !!(panel.settings && panel.settings._cfg && panel.preview);
  }, null, { timeout: 30000 });
  /* The profile section starts collapsed (only its header shows). Tests that work with the profile controls get it expanded,
     as a user would do; options.collapsed keeps it as the Studio opens. */
  if (!options.collapsed) {
    await page.evaluate(() => {
      const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
      const section = center.canonRoot?.querySelector('details.studio-profile');
      if (section) section.open = true;
    });
  }
  return page.locator(PANEL);
}

/* Close whatever sheet is open (the X / dismiss path), and wait for the dashboard behind it. */
async function close(page) {
  await ready(page);
  await page.evaluate(() => {
    const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
    if (center.sheetOpen) center.closeSheet(false, false, true);
  });
  await page.waitForFunction(() => {
    const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
    const veil = center.shadowRoot.querySelector('.cc-veil');
    return !center.sheetOpen && (!veil || veil.hidden);
  }, null, { timeout: 15000 });
}

/* Open a workspace by its Client-facing legacy page name (settings, chargers, history, notifications, preconditioning,
   logs, maintenance, health). The panel's own navigateMode maps those names to their Control Center workspace, so the test
   enters through the same router an old address or link uses. Resolves once that workspace has rendered. */
/* 'settings' is ready when the mounted canonical settings widget, its config and the real card preview exist (the other
   names are ready when the Control Center reports their sheet kind, below). */
const SETTINGS_READY = () => { const p = document.querySelector('deepal-companion-panel'); return !!(p.settings && p.preview && p.settings._cfg); };
/* The sheet kind each legacy page name opens. The Control Center reports it on itself, which is the one signal that does
   not depend on how deep the mounted editor's own DOM happens to be. */
const LEGACY_KIND = {
  chargers: 'tariffs', history: 'sessions', notifications: 'alerts', preconditioning: 'schedules',
  logs: 'activity', maintenance: 'maintenance', health: 'diagnostics',
};
/* A profile change or a connection retry can rebuild the panel while a route is delivered, in which case the workspace is
   mounted on the new Control Center instead. Retry the route a few times rather than reporting a false failure. */
async function legacy(page, mode) {
  const kind = LEGACY_KIND[mode];
  let last;
  for (let attempt = 0; attempt < 4; attempt++) {
    await ready(page);
    await page.evaluate(m => document.querySelector('deepal-companion-panel').navigateMode(m), mode);
    try {
      if (mode === 'settings') await page.waitForFunction(SETTINGS_READY, null, { timeout: 10000 });
      else if (kind) await page.waitForFunction(k => {
        const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
        return !!center && center.sheetOpen && center.sheetKind === k;
      }, kind, { timeout: 10000 });
      return page.locator(PANEL);
    } catch (error) { last = error; await page.waitForTimeout(400); }
  }
  throw last;
}

/* The sheet body currently mounted (a Playwright locator), for tests that assert inside an editor. */
function sheet(page, kind) {
  return page.locator(PANEL).locator('.cc-veil .cc-sheet' + (kind ? '[data-kind="' + kind + '"]' : '') + ' .sh-body');
}


/* Shadow-piercing lookups for tests whose component now lives inside a Control Center sheet (a canonical page runs in its
   own shadow root there). window.__dq(selector) returns the first match and window.__dqa(selector) every match, searching
   the panel's shadow root and every open shadow root below it (the sheet, its canonical host, the card preview). A selector
   is matched inside one root at a time, so use the component's own class (for example ".cl"), not a path across roots. */
async function deep(page) {
  await page.evaluate(() => {
    const scopes = () => {
      const out = [], walk = node => { out.push(node); for (const el of node.querySelectorAll('*')) if (el.shadowRoot) walk(el.shadowRoot); };
      const panel = document.querySelector('deepal-companion-panel'); if (panel?.shadowRoot) walk(panel.shadowRoot);
      return out;
    };
    window.__dq = selector => { for (const scope of scopes()) { const hit = scope.querySelector(selector); if (hit) return hit; } return null; };
    window.__dqa = selector => scopes().flatMap(scope => [...scope.querySelectorAll(selector)]);
  });
}

module.exports = { deep, PANEL, center, ready, go, open, studio, close, sheet, legacy };
