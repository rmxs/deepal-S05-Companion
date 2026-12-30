/* Valet Guard (source/companion-valet.js) on the real card bundle, with a small fake backend that answers with the
 * documented shapes. Nothing here reaches a car: every request is recorded.
 * Run: node tests/test_valet_window.cjs   (FRONTEND_DIR=<dir> tests another built copy)
 */
const fs = require("fs"), path = require("path"), http = require("http"), assert = require("assert"), vm = require("vm");
const repo = path.resolve(__dirname, "..");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(repo, "node_modules/playwright-core"));
const base = process.env.FRONTEND_DIR ? path.resolve(process.env.FRONTEND_DIR) : path.join(repo, "custom_components/deepal_companion/frontend");
const mime = { ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png" };
const server = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x"), rel = u.pathname.startsWith("/deepal_companion/frontend/") ? decodeURIComponent(u.pathname.slice(27)) : null;
  if (rel !== null) {
    const f = path.resolve(base, rel);
    if (f.startsWith(base) && fs.existsSync(f)) { r.setHeader("Content-Type", mime[path.extname(f)] || "application/octet-stream"); r.end(fs.readFileSync(f)); return; }
    r.writeHead(404); r.end(); return;
  }
  r.setHeader("Content-Type", "text/html");
  r.end('<!doctype html><html><body style="margin:0;background:#0c0e10;font:14px Arial;--card-background-color:#1c1e22;--primary-background-color:#111316;--primary-text-color:#f2f4f7;--secondary-text-color:#a8b0ba;--divider-color:#34383e"><div id="w"></div></body></html>');
});
const NOW = Date.UTC(2026, 11, 29, 23, 5) / 1000; /* Tuesday 29 December 2026, 23:05 UTC */
let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; }, eq = (a, b, message) => { assert.deepStrictEqual(a, b, message); checks++; };

async function card(page, o = {}) {
  await page.clock.setSystemTime(NOW * 1000);
  await page.evaluate((o) => {
    document.getElementById("w").innerHTML = "";
    window.asked = []; window.services = []; window.subs = []; window.held = []; window.hold = new Set(); window.fail = { ...o.fail }; window.other = []; window.summaries = {};
    const lay = window.lay = (a, b) => { for (const [k, v] of Object.entries(b || {})) a[k] = v && typeof v === "object" && !Array.isArray(v) && a[k] && typeof a[k] === "object" ? lay({ ...a[k] }, v) : v; return a; };
    const T0 = window.T0 = Math.floor(Date.now() / 1000);
    const settings = { unlock: true, openings: true, distance: true, distance_km: 3, battery: false };
    window.summaryOver = o.summary || null;
    window.makeBase = () => ({ revision: 2, settings: { ...settings }, notify: { enabled: true, phones: 1 }, now: T0, active: null, last: null });
    window.makeActive = (over = {}) => lay({ id: "s1", start: T0 - 10500, phase: "guarding", parked_at: T0 - 10020, duration: 10500, distance: 2.3, unit: "km", distance_partial: false,
      battery: 76, battery_start: 78, notifications: 2, incidents: 2, last_event: { kind: "door_open", role: "door_fl", time: T0 - 3600 }, last_signal: T0 - 300,
      locked: true, unlocked: false }, over);
    window.makeSummary = (over = {}) => lay({ id: "s1", start: T0 - 10500, end: T0, parked_at: T0 - 10020, odometer_start: 2808.7, odometer_end: 2811, distance: 2.3, unit: "km", distance_partial: false,
      battery_start: 78, battery_end: 76, openings: 2, notifications: 2, incidents: 2, duration: 10500,
      timeline: [{ kind: "handover", time: T0 - 10500 }, { kind: "parked", time: T0 - 10020 }, { kind: "unlocked_open", roles: ["door_fl"], time: T0 - 4620 },
        { kind: "locked", time: T0 - 4380 }, { kind: "received", time: T0 }] }, window.summaryOver || {}, over);
    window.state = lay(window.makeBase(), o.over || {});
    if (o.active) window.state = { ...window.state, revision: 5, active: window.makeActive(o.active === true ? {} : o.active) };
    if (o.last) window.state = { ...window.state, last: window.makeSummary(o.last === true ? {} : o.last) };
    const answer = (op, d) => {
      const st = window.state;
      if (op === "valet_get") return { ...st, now: Math.floor(Date.now() / 1000) };
      if (op === "valet_start") {
        if (st.active) return { accepted: false, reason: "already_active", ...st };
        window.state = { ...st, revision: st.revision + 1, active: window.makeActive() };
        return { accepted: true, reason: null, ...window.state };
      }
      if (op === "valet_end") {
        if (!st.active) return { accepted: false, reason: "not_active", ...st };
        if (st.active.id !== d.id) return { accepted: false, reason: "wrong_session", ...st };
        const summary = window.makeSummary({ id: st.active.id, start: st.active.start });
        window.summaries[summary.id] = summary;
        window.state = { ...st, revision: st.revision + 1, active: null, last: summary };
        return { accepted: true, reason: null, summary, ...window.state };
      }
      if (op === "valet_report") return window.summaries[d.id] || { ...(st.last || window.makeSummary()), id: d.id, timeline: window.makeSummary().timeline };
      return { ...st };
    };
    const stamp = new Date().toISOString(), st = (id, state, attributes = {}) => [id, { entity_id: id, state: String(state), attributes, last_changed: stamp, last_updated: stamp }];
    const s = Object.fromEntries([["battery_level", 62], ["remaining_range", 95], ["power_status", "off"], ["total_odometer", 2811]].map(([k, v]) => st("sensor.s05_" + k, v)).concat([
      st("lock.s05_doors", "locked"), st("switch.s05_charge_schedule", "on"), st("time.s05_charge_schedule_start", "23:00:00"), st("time.s05_charge_schedule_end", "07:00:00")]));
    const config = { prefix: "s05", ...o.config };
    window.hassOf = (more = {}) => ({
      locale: { language: "en", time_format: "24", ...o.locale }, language: (o.locale || {}).language || "en", user: { id: "a", is_admin: true }, states: s, entities: {}, devices: {}, services: {},
      config: { time_zone: "UTC", unit_system: { temperature: "°C", length: "km" } }, themes: { darkMode: true },
      connection: { subscribeMessage: async (fn) => { window.subs.push(fn); return () => {}; } },
      callService: async (...a) => { window.services.push(a); }, callApi: async () => ({}),
      callWS: async (m) => {
        if (String(m.op).startsWith("valet_")) {
          window.asked.push([m.op, structuredClone(m.data)]);
          if (o.older) throw Object.assign(new Error("Unknown Companion operation"), { code: "invalid_format" });
          const stop = window.fail[m.op];
          if (window.hold.has(m.op)) await new Promise((r) => window.held.push(r));
          if (stop) throw typeof stop === "string" ? Object.assign(new Error(stop), { code: "invalid_format" }) : stop;
          return structuredClone(answer(m.op, m.data));
        }
        window.other.push(m.op || m.type);
        if (m.op === "list") return [{ id: "car", name: "Demo car" }];
        if (m.op === "config_get") return { vehicle_id: "car", view_id: "probe", view_name: "probe", revision: [1, 1], config, charge_prompt: null };
        if (m.op === "plan_access") return { can_control: true };
        return m.op === "sessions" ? [] : {};
      }, ...more,
    });
    const c = document.createElement("deepal-companion-card");
    c.id = "c"; c.style.cssText = "display:block;margin:0 auto;max-width:460px";
    c.setConfig({ type: "custom:deepal-companion-card", vehicle_id: "car", view_id: "probe", ...config });
    document.getElementById("w").append(c); c.hass = window.testHass = window.hassOf(); window.c = c;
  }, o);
  await page.waitForFunction(() => c._built && c._companion?.vehicle_id === "car" && c._compConfigSignature);
  await settle(page);
}
const settle = async (page) => { await page.evaluate(async () => { for (let i = 0; i < 14; i++) await new Promise((r) => { const k = new MessageChannel(); k.port1.onmessage = r; k.port2.postMessage(0); }); }); };
const run = async (page, ms) => { await page.clock.runFor(ms); await settle(page); };
const open = async (page) => { await page.evaluate(() => { c._valetSheet = true; c._force(); }); await settle(page); await run(page, 400); };
const close = async (page) => { await page.evaluate(() => c._closeTop()); await settle(page); };
const press = async (page, selector) => { await page.evaluate((q) => { const n = c.shadowRoot.querySelector("#box " + q); if (!n) throw new Error("not there: " + q); n.focus?.(); n.click(); }, selector); await settle(page); };
const body = (page) => page.evaluate(() => c.shadowRoot.querySelector("#box").innerText.replaceAll("\u00a0", " ").replaceAll("\u202f", " "));
const names = (page) => page.evaluate(() => asked.map((a) => a[0])), forget = (page) => page.evaluate(() => { asked.length = 0; });
const commands = (page) => page.evaluate(() => asked.filter((a) => /^valet_(start|end|settings)$/.test(a[0])).concat(services.filter((a) => /^(lock|unlock|cover|climate|button)/.test(a[0]))));
const isOpen = (page) => page.evaluate(() => !!c.shadowRoot.querySelector("#sheet.show"));
const has = async (page, text, message) => { const now = await body(page); ok(now.includes(text), (message || "shows") + ": " + JSON.stringify(text) + " in\n" + now); };
const not = async (page, text, message) => { const now = await body(page); ok(!now.includes(text), (message || "does not show") + ": " + JSON.stringify(text) + " in\n" + now); };

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME || undefined });
  const watchdog = setTimeout(() => { console.error("TEST TIMEOUT"); process.exit(1); }, 280000), lines = []; watchdog.unref();
  try {
    /* ── the window's texts exist in the four dictionaries; the Greek table is exact ── */
    const langs = { window: {} }; vm.createContext(langs);
    for (const code of ["el", "de", "es", "it"]) vm.runInContext(fs.readFileSync(path.join(base, "lang", code + ".js"), "utf8"), langs);
    const dicts = langs.window.__DEEPAL_COMPANION_LANGS;
    for (const text of ["Valet", "Valet Guard", "Valet active", "Valet active since {0}", "Watching while you are away", "I handed the car over", "I got the car back", "No command is sent to the car.",
      "Handed over at {0}", "Parked and locked", "Waiting for it to be parked and locked", "Last event", "No events", "Last signal from the car", "You handed it over",
      "It was parked and locked", "You got it back", "Openings", "Notifications are off. I will only keep the history.", "I will notify you {0}.", "if it moves more than {0} km"])
      for (const code of ["el", "de", "es", "it"]) ok(dicts[code].dict[text], code + " has " + text);
    const greek = { "Valet Guard": "Valet Guard", "Valet active since {0}": "Valet ενεργό από τις {0}", "Watching while you are away": "Επιτήρηση όσο λείπεις",
      "I handed the car over": "Παρέδωσα το αμάξι", "I got the car back": "Το παρέλαβα", "No command is sent to the car.": "Δεν στέλνεται καμία εντολή στο αμάξι.",
      "Handed over at {0}": "Το παρέδωσες στις {0}", "Parked and locked": "Παρκαρισμένο και κλειδωμένο", "Waiting for it to be parked and locked": "Περιμένω να παρκάρει και να κλειδώσει",
      "Last event": "Τελευταίο συμβάν", "No events": "Κανένα συμβάν", "Last signal from the car": "Τελευταίο σήμα από το αμάξι", "You handed it over": "Το παρέδωσες",
      "It was parked and locked": "Πάρκαρε και κλείδωσε", "You got it back": "Το παρέλαβες", "Openings": "Ανοίγματα" };
    for (const [key, value] of Object.entries(greek)) eq(dicts.el.dict[key], value, "Greek " + key);

    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: "en-US", timezoneId: "UTC" });
    page.on("pageerror", (e) => lines.push("PAGEERROR " + e.message)); page.on("console", (m) => lines.push(m.text()));
    await page.clock.install({ time: NOW * 1000 });
    await page.goto("http://127.0.0.1:" + server.address().port);
    await page.addScriptTag({ url: "/deepal_companion/frontend/companion-card.js" });

    /* ── Valet is on by default: a new profile shows it, an old saved list gets it last, and a saved hidden list keeps it hidden ── */
    const all = ["lock", "windows", "trunk", "climate", "precondition", "tires", "cabin", "flash", "honk", "find", "location", "departure", "trips", "valet"];
    const button = () => page.evaluate(() => c.shadowRoot.querySelector('#actions [data-id="valet"]')?.closest(".cell") ?? null);
    const buttonText = () => page.evaluate(() => c.shadowRoot.querySelector('#actions [data-id="valet"]')?.closest(".cell")?.textContent ?? null);
    const buttonClass = () => page.evaluate(() => c.shadowRoot.querySelector('#actions [data-id="valet"]')?.className ?? "");
    const liveLine = () => page.evaluate(() => { const n = c.shadowRoot.querySelector("#valetlive"); return { hidden: n.hidden, text: n.innerText.replaceAll("\u00a0", " "), rows: n.querySelectorAll(".vl-live-row").length }; });
    const sign = () => page.evaluate(() => { const R = c.shadowRoot, n = R.querySelector("#valetpost"), k = R.querySelector("#status .vl-key"), seen = (e) => !!e && e.getClientRects().length > 0; return { hidden: !seen(n), label: n.getAttribute("aria-label"), icon: !!n.querySelector("svg.i"), key: seen(k), keyLabel: k?.getAttribute("aria-label") ?? "" }; });
    await card(page); ok(await button(), "new user: Valet button is shown"); ok((await buttonText()).includes("Valet"), "its caption is Valet"); ok((await liveLine()).hidden, "no active line without a session"); ok((await sign()).hidden && !(await sign()).key, "no Valet sign and no key without a session"); eq(await names(page), ["valet_get"], "the shared session is read once on load");
    eq(await page.evaluate(() => c._c.buttons.slice(-1)[0]), "valet", "a new profile puts Valet last in the list");
    await card(page, { config: { buttons: all.slice(0, -1), buttons_hidden: [] } }); ok(await button(), "a saved list from before Valet shows it, last");
    await card(page, { config: { buttons_hidden: ["honk", "valet"] } }); eq(await button(), null, "a saved hidden list with valet keeps it hidden");
    await card(page, { config: { buttons: all, buttons_hidden: [] } }); ok(await button(), "switched on: the button is shown"); ok((await buttonText()).includes("Valet"), "rest caption is Valet"); ok(!(await buttonClass()).includes(" on "), "not active at rest");
    await forget(page); await page.evaluate(() => c.shadowRoot.querySelector('#actions [data-id="valet"]').click()); await settle(page);
    ok(await page.evaluate(() => c._valetSheet), "a tap only opens the window"); eq(await commands(page), [], "opening sends no start or end");

    /* ── state 1: not active, with the real settings ── */
    for (const text of ["Valet Guard", "Watching while you are away", "I will notify you if it unlocks, if something opens or if it moves more than 3 km.", "I handed the car over", "No command is sent to the car."]) await has(page, text);
    await not(page, "Duration", "state 1 has nothing else");
    ok(await page.evaluate(() => c.shadowRoot.querySelector("#box .dk-art").getAttribute("style").includes("valet-bg.webp")), "the header picture");
    ok(await page.evaluate(() => c.shadowRoot.querySelector("#box .hd .eic svg")?.innerHTML.includes("M10.8 2.2")), "the Valet icon in the header");
    await close(page);
    await card(page, { over: { settings: { unlock: false, openings: false, distance: true, distance_km: 5, battery: true } }, config: { buttons: all, buttons_hidden: [] } }); await open(page);
    await has(page, "I will notify you if it moves more than 5 km or if the battery drops.");
    await close(page);
    await card(page, { over: { notify: { enabled: false, phones: 0 } }, config: { buttons: all, buttons_hidden: [] } }); await open(page);
    await has(page, "Notifications are off. I will only keep the history.");
    await close(page);
    await card(page, { over: { notify: { enabled: true, phones: 0 } }, config: { buttons: all, buttons_hidden: [] } }); await open(page); await has(page, "Notifications are off. I will only keep the history."); await close(page);
    await card(page, { over: { settings: { unlock: false, openings: false, distance: false, battery: false } }, config: { buttons: all, buttons_hidden: [] } }); await open(page);
    await has(page, "No alerts are switched on. I will only keep the history."); await close(page);

    /* ── one press, one request; disabled while sending; active state ── */
    await card(page, { config: { buttons: all, buttons_hidden: [] } }); await open(page); await forget(page);
    await page.evaluate(() => hold.add("valet_start")); await press(page, '[data-vl="start"]');
    eq(await commands(page), [["valet_start", {}]], "one start request"); ok(await page.evaluate(() => c.shadowRoot.querySelector('#box [data-vl="start"]').disabled), "disabled while sending");
    await press(page, '[data-vl="start"]'); eq(await commands(page), [["valet_start", {}]], "a double tap sends nothing twice");
    await page.evaluate(() => held.splice(0).forEach((r) => r())); await settle(page); await run(page, 400);
    for (const text of ["Valet Guard", "Handed over at 20:10", "Duration", "2:55", "hours", "Parked and locked", "Opened: Front left door", "Last event", "22:05", "Last signal from the car", "23:00", "I got the car back"])
      await has(page, text);
    await not(page, "No command is sent to the car.", "no note in the active state");
    eq((await liveLine()).hidden, false, "active line shown"); ok((await liveLine()).text.includes("Valet active since 20:10") && (await liveLine()).text.includes("Parked and locked"), "active line title and chip text");
    { const sg = await sign(); ok(!sg.hidden && sg.label === "Valet active" && sg.icon && !sg.key, "active: the Valet sign with the key stands beside the car", sg); }
    ok(await page.evaluate(() => { const l = c.shadowRoot.querySelector("#valetlive").getBoundingClientRect(), a = c.shadowRoot.querySelector("#actions").getBoundingClientRect(); return l.top >= a.bottom - 1 && l.bottom <= a.bottom + 90; }), "active line sits directly under the control buttons");
    ok((await buttonClass()).includes("on") && (await buttonClass()).includes("ok"), "active look: green on"); ok((await buttonText()).includes("Valet active"), "active caption");
    eq(await commands(page), [["valet_start", {}]], "still only the one start");
    /* the duration runs with one timer while the window is open */
    await run(page, 60000); await has(page, "2:56", "duration ticks"); ok(await page.evaluate(() => !!c._valet.win?.beat), "one timer exists while open");
    await close(page); ok(await page.evaluate(() => !c._valet.win), "closing stops the timer");
    ok(await page.evaluate(() => !c.shadowRoot.querySelector("#sheet.show")), "window closes");

    /* ── failure stays, shows the error in the usual toast, and allows another try ── */
    await card(page, { fail: { valet_start: "Connection lost" }, config: { buttons: all, buttons_hidden: [] } }); await open(page); await forget(page);
    await press(page, '[data-vl="start"]'); await run(page, 400);
    ok((await body(page)).includes("Connection lost"), "error shown in the window"); ok(await page.evaluate(() => (c.shadowRoot.querySelector("#toast").innerText || "").includes("Connection lost")), "the usual toast shows the error");
    await has(page, "Watching while you are away", "stays in state 1"); ok(!(await page.evaluate(() => c.shadowRoot.querySelector('#box [data-vl="start"]').disabled)), "button can be pressed again");
    eq(await commands(page), [["valet_start", {}]], "the failed press is not repeated by itself");
    await page.evaluate(() => { fail = {}; }); await press(page, '[data-vl="start"]'); await run(page, 400);
    eq((await commands(page)).length, 2, "the retry sends one more request"); await has(page, "Handed over at 20:10");

    /* ── older backend ── */
    await card(page, { older: true, config: { buttons: all, buttons_hidden: [] } }); await open(page);
    await has(page, "Restart Home Assistant to load the updated Companion backend, then try again."); ok(await page.evaluate(() => !!c.shadowRoot.querySelector('#box [data-vl="retry"]')), "retry is offered");
    eq(await commands(page), [], "older backend sends nothing"); eq(lines.filter((l) => l.startsWith("PAGEERROR")), [], "no page error with an older backend");

    /* ── follow another phone: it starts, then ends while the window is open ── */
    await card(page, { over: { settings: { unlock: true, openings: true, distance: true, distance_km: 3, battery: false } }, config: { buttons: all, buttons_hidden: [] } });
    await open(page); await has(page, "Watching while you are away");
    await page.evaluate(() => { window.state = { ...window.state, revision: 7, active: window.makeActive() }; subs.forEach((f) => f({ vehicle_id: "car", revision: 7 })); }); await settle(page); await run(page, 3000);
    await has(page, "Handed over at 20:10", "follows a session started elsewhere");
    await forget(page);
    await page.evaluate(() => { const sum = window.makeSummary(); window.state = { ...window.state, revision: 8, active: null, last: sum }; window.summaries.s1 = sum; subs.forEach((f) => f({ vehicle_id: "car", revision: 8 })); });
    await settle(page); await run(page, 4000);
    for (const text of ["Today, 20:10 to 23:05", "Duration", "2:55", "Trip", "2.3 km", "Battery", "78 → 76%", "Openings", "Notifications", "You handed it over", "20:10", "It was parked and locked", "20:18", "Unlocked and opened: Front left door", "21:48", "It was locked", "21:52", "You got it back", "23:05", "OK"])
      await has(page, text);
    eq(await page.evaluate(() => asked.filter((a) => a[0] === "valet_report").length), 1, "the ended session's summary is read once");
    ok((await liveLine()).hidden, "active line disappears at the end"); ok((await sign()).hidden && !(await sign()).key, "the Valet sign and key hide after I got the car back"); ok(!(await buttonClass()).includes("on"), "button back to rest"); ok((await buttonText()).includes("Valet") && !(await buttonText()).includes("Valet active"), "rest caption");
    /* OK closes; the next opening starts from state 1 */
    await press(page, '[data-vl="ok"]'); ok(!(await isOpen(page)), "OK closes the window"); await open(page); await has(page, "Watching while you are away", "next opening is state 1");

    /* ── I got the car back: one request, summary in the same window, next opening state 1 ── */
    await card(page, { active: true, config: { buttons: all, buttons_hidden: [] } }); await open(page); await forget(page);
    await page.evaluate(() => hold.add("valet_end")); await press(page, '[data-vl="end"]');
    eq(await commands(page), [["valet_end", { id: "s1" }]], "one end request with the session id"); ok(await page.evaluate(() => c.shadowRoot.querySelector('#box [data-vl="end"]').disabled), "disabled while sending");
    await press(page, '[data-vl="end"]'); eq(await commands(page), [["valet_end", { id: "s1" }]], "double tap end sends nothing twice");
    await page.evaluate(() => held.splice(0).forEach((r) => r())); await settle(page); await run(page, 400);
    await has(page, "Today, 20:10 to 23:05"); await has(page, "2:55"); await has(page, "OK"); eq(await commands(page), [["valet_end", { id: "s1" }]], "the summary stays in the same window");
    await close(page); await open(page); await has(page, "Watching while you are away", "after closing, the next opening is state 1");

    /* ── over 24 hours: days and hours on two small lines, clear of the picture at 320 and 390 px ── */
    await card(page, { active: { start: NOW - (2 * 86400 + 3 * 3600) }, config: { buttons: all, buttons_hidden: [] } }); await open(page);
    await has(page, "2 days"); await has(page, "3 hours");
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const fit = await page.evaluate(() => {
        const d = c.shadowRoot.querySelector("#box .vl-dur"), body = c.shadowRoot.querySelector("#box .msbody"), lines = d?.querySelectorAll(".vl-lines > span") || [];
        return { lines: lines.length, ratio: d && body ? d.getBoundingClientRect().width / body.getBoundingClientRect().width : 9, scroll: body ? body.scrollWidth - body.clientWidth : 9 };
      });
      ok(fit.lines === 2 && fit.ratio <= 0.53 && fit.scroll <= 1, "long duration stays left of the picture at " + width + " px: " + JSON.stringify(fit));
    }
    await page.setViewportSize({ width: 390, height: 844 }); await close(page);

    /* ── the duration counts minutes by the clock: 23:02:30 to 23:05:00 shows 23:02 – 23:05 and 3 minutes ── */
    await card(page, { active: { start: NOW - 150 }, config: { buttons: all, buttons_hidden: [] } }); await open(page);
    eq(await page.evaluate(() => [c.shadowRoot.querySelector("#box [data-vl-val]")?.textContent, c.shadowRoot.querySelector("#box [data-vl-unit]")?.textContent]), ["3", "minutes"], "a duration under three minutes by the clock counts the clock minutes");
    eq((await body(page)).includes("Handed over at 23:02"), true, "the clock time it shows");
    await close(page);
    await card(page, { active: true, summary: { start: NOW - 150, end: NOW, duration: 150 }, config: { buttons: all, buttons_hidden: [] } }); await open(page); await forget(page);
    await press(page, '[data-vl="end"]'); await run(page, 400);
    eq(await page.evaluate(() => [c.shadowRoot.querySelector("#box .vl-dur [data-vl-val]")?.textContent, c.shadowRoot.querySelector("#box .vl-dur [data-vl-unit]")?.textContent]), ["3", "minutes"], "the summary uses the same rule");
    await close(page);

    /* ── no event yet: the row says so, without the label underneath ── */
    await card(page, { active: { last_event: null, last_signal: null } }); await open(page);
    await has(page, "No events"); await not(page, "Last event", "no label under a missing event");
    await close(page);

    /* ── null values are dashes, never zero ── */
    await card(page, { active: true, summary: { distance: null, battery_start: null, battery_end: null, openings: null, notifications: null }, over: { settings: { unlock: true, openings: true, distance: false, battery: false } }, config: { buttons: all, buttons_hidden: [] } });
    await open(page); await forget(page); await press(page, '[data-vl="end"]'); await run(page, 400);
    const nullBody = await body(page);
    ok(nullBody.includes("—"), "missing values show a dash"); ok(!/\b0\b/.test(nullBody.split("Duration")[0] || ""), "no zero for a missing value");

    /* ── active line shows even when the Valet button is hidden; not in the settings preview ── */
    await card(page, { active: true, config: { buttons_hidden: ["valet"] } }); ok((await liveLine()).hidden === false, "active line is shown with the button hidden"); eq(await button(), null, "button stays hidden");
    ok((await liveLine()).text.includes("Valet active since 20:10"), "line says when it started");
    await page.evaluate(() => { c._isCompanionPreview = true; c._force(); }); await settle(page); ok((await liveLine()).hidden, "active line is hidden in the preview with live data"); ok((await sign()).hidden && !(await sign()).key, "the Valet sign and key are hidden in the settings preview");
    await page.evaluate(() => { c._isCompanionPreview = false; c._force(); }); await settle(page); ok((await liveLine()).hidden === false, "back in the card it returns"); ok(!(await sign()).hidden, "back in the card the Valet sign returns");

    /* ── the Valet sign clears the name, range, top buttons, lock status and the bottom-right button at 320, 390 and 440, with or without the range; it is not a button ── */
    const touch = [];
    for (const width of [320, 390, 440]) for (const show of [["name", "plate", "range", "cloud", "updated"], ["name", "plate", "cloud", "updated"]]) {
      await page.setViewportSize({ width, height: 900 });
      await card(page, { active: true, config: { buttons: all, buttons_hidden: [], hero_show: show } });
      const bad = await page.evaluate(() => {
        const R = c.shadowRoot, s = R.querySelector("#valetpost"), t = s.getBoundingClientRect(), out = [];
        if (s.hidden || !t.width || !t.height) return ["no sign"];
        if (s.querySelector("button, [role]")) out.push("a control inside the sign");
        const hit = (b, name) => { if (b.width && b.height && t.left < b.right && t.right > b.left && t.top < b.bottom && t.bottom > b.top) out.push(name); };
        for (const n of R.querySelectorAll(".hero-top .title, #nm, #plate, #total, .meta .rfs, #locbtn")) if (!n.hidden && !n.closest("[hidden]")) hit(n.getBoundingClientRect(), n.id || n.className.split(" ")[0]);
        hit(R.querySelector("#status").getBoundingClientRect(), "status"); hit(R.querySelector("#foot").getBoundingClientRect(), "foot");
        return out;
      });
      if (bad.length) touch.push(`${width} ${show.includes("range") ? "range" : "no range"}: ${bad.join(", ")}`);
    }
    eq(touch, [], "the Valet sign stays clear of every other text and button");
    /* ── seen from above, while charging and in a photo style the key sits beside the lock instead; the map hides both ── */
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [name, o] of [["photo", { config: { hero_style: "photo" } }], ["top", {}]]) {
      await card(page, { active: true, ...o }); if (name === "top") { await page.evaluate(() => { c._hview = "top"; c._force(); }); await settle(page); }
      const sg = await sign(); ok(sg.hidden && sg.key && sg.keyLabel === "Valet active", name + ": the key beside the lock, no sign on the picture", sg);
    }
    await page.evaluate(() => { c._hview = "iso"; c._force(); }); await settle(page); ok(!(await sign()).hidden && !(await sign()).key, "back at the side view the sign returns and the key goes");
    await page.setViewportSize({ width: 390, height: 844 }); await card(page, { active: true, config: { buttons: all, buttons_hidden: [] } });
    await page.evaluate(() => c.shadowRoot.querySelector("#valetpost").click()); await settle(page); eq(await commands(page), [], "tapping the Valet sign sends nothing"); ok(await page.evaluate(() => !c._valetSheet), "tapping the Valet sign opens no window");
    await card(page, { active: true, config: { buttons_hidden: ["valet"] } }); ok(!(await sign()).hidden, "the Valet sign stays with the button hidden");

    /* ── the active line is a section: under the buttons for old profiles, moves where Sections says, and the switch hides it ── */
    const oldOrder = ["hero", "actions", "status", "charge", "curve", "stats", "location", "info", "costs", "reminder", "refuel"];
    await card(page, { active: true, config: { order: oldOrder } });
    eq(await page.evaluate(() => c._c.order.indexOf("valet") === c._c.order.indexOf("actions") + 1), true, "an old profile puts Valet right after the buttons");
    ok(await page.evaluate(() => { const l = c.shadowRoot.querySelector("#valetlive").getBoundingClientRect(), a = c.shadowRoot.querySelector("#actions").getBoundingClientRect(); return l.top >= a.bottom - 1 && l.height > 0; }), "the line sits under the buttons");
    await card(page, { active: true, config: { order: ["hero", "actions", "status", "charge", "valet", "stats", "location", "info", "costs", "reminder", "refuel"] } });
    ok(await page.evaluate(() => { const l = c.shadowRoot.querySelector("#valetlive"), r = l.getBoundingClientRect(), a = c.shadowRoot.querySelector("#actions").getBoundingClientRect(), s = c.shadowRoot.querySelector("#stats").getBoundingClientRect(); return l.style.order === "4" && r.top >= a.bottom - 1 && r.bottom <= s.top + 1; }), "the line appears where the saved order puts it");
    await card(page, { active: true, config: { hidden: ["charge", "costs", "valet"] } });
    eq(await page.evaluate(() => getComputedStyle(c.shadowRoot.querySelector("#valetlive")).display), "none", "the section switch hides the line"); ok(!(await sign()).hidden, "the line hidden in Sections leaves the Valet sign on the picture");
    const listed = await page.evaluate(() => {
      const s = document.createElement("deepal-companion-settings"), got = []; s.style.cssText = "position:fixed;inset:0;height:800px;overflow:auto;z-index:9999;background:#111"; document.getElementById("w").append(s); s.hass = testHass; s.onPatch = (p) => got.push(p);
      s.cfg = __DEEPAL_COMPANION_UI.normalize({ prefix: "s05" }); window.settingsProbe = { s, got };
      const group = [...s.shadowRoot.querySelectorAll(".grp[data-sec]")].find((g) => g.dataset.sec === "layout:Sections");
      group?.querySelector(".gh").click();
      const rows = [...s.shadowRoot.querySelectorAll('[data-dk="sec"]')].map((r) => r.dataset.id);
      return { rows, label: s.shadowRoot.querySelector('[data-dk="sec"][data-id="valet"] span')?.textContent || "" };
    });
    ok(listed.rows.includes("valet") && listed.rows.indexOf("valet") === listed.rows.indexOf("actions") + 1, "Sections lists Valet right after the control buttons: " + JSON.stringify(listed.rows));
    eq(listed.label, "Valet (while active)", "its name in the list");
    const arrow = await page.evaluate(() => { const p = window.settingsProbe; p.got.length = 0; p.s.shadowRoot.querySelector('[data-mv="sec|valet|1"]').click(); return p.got; });
    const movedOrder = ["hero", "status", "actions", "charge", "valet", "curve", "stats", "location", "info", "costs", "reminder", "refuel"];
    eq(arrow.length, 1, "the arrow saves one order"); eq(arrow[0].order, movedOrder, "the arrow saves the new order");
    await page.waitForTimeout(500);
    const dragged = await page.evaluate(() => {
      const p = window.settingsProbe; p.got.length = 0;
      const g = p.s.shadowRoot.querySelector('[data-dk="sec"][data-id="valet"] .grip'), gr = g.getBoundingClientRect(), t = p.s.shadowRoot.querySelector('[data-dk="sec"][data-id="charge"]').getBoundingClientRect();
      if (!t.width) return [];
      const fire = (type, x, y) => g.dispatchEvent(new PointerEvent(type, { pointerId: 3, pointerType: "touch", isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0 }));
      fire("pointerdown", gr.left + gr.width / 2, gr.top + gr.height / 2);
      fire("pointermove", t.left + t.width / 2, t.top + t.height / 2);
      fire("pointerup", t.left + t.width / 2, t.top + t.height / 2);
      return p.got;
    });
    eq(dragged.length, 1, "the drag saves one order"); eq(dragged[0].order, movedOrder.filter((x) => x !== "refuel"), "the drag saves the new order (no refuelling row on a car without a tank)");
    const sw = await page.evaluate(() => { const p = window.settingsProbe; p.got.length = 0; p.s.shadowRoot.querySelector('[data-vis="sec|valet"]').click(); return p.got; });
    eq(sw, [{ hidden: ["charge", "costs", "valet"] }], "the switch hides the section");
    await page.evaluate(() => { window.settingsProbe.s.remove(); window.settingsProbe = null; });

    /* ── Energy and Tablet designs keep the line in their grid; Minimal and Ultra keep their layout ── */
    await card(page, { active: true, config: { companion_design: "energy" } });
    eq(await page.evaluate(() => getComputedStyle(c.shadowRoot.querySelector("#valetlive")).order), "2", "energy: the line stays below the buttons");
    ok(await page.evaluate(() => { const r = (s) => c.shadowRoot.querySelector(s).getBoundingClientRect(), l = r("#valetlive"), a = r("#actions"), i = r("#info"); return l.top >= a.bottom - 1 && l.bottom <= i.top + 1; }), "energy: the line sits between the buttons and the info");
    await page.setViewportSize({ width: 1000, height: 900 });
    await card(page, { active: true, config: { companion_design: "tablet" } });
    ok(await page.evaluate(() => { const s = getComputedStyle(c.shadowRoot.querySelector("#valetlive")); return s.gridColumnStart === "1" && s.gridColumnEnd === "-1"; }), "tablet wide: the line spans the card");
    for (const design of ["minimal", "ultra"]) { await card(page, { active: true, config: { companion_design: design } }); ok(await page.evaluate(() => ["#hero", "#actions", "#stats", "#info"].every((s) => getComputedStyle(c.shadowRoot.querySelector(s)).display === "none")), design + " keeps its layout"); }
    await page.setViewportSize({ width: 390, height: 844 });

    /* ── destroy owns the timer and the listeners ── */
    await open(page); ok(await page.evaluate(() => !!c._valet.win?.beat), "timer while open");
    await page.evaluate(() => { c.remove(); }); await settle(page); ok(await page.evaluate(() => !c._valet?.win), "destroy stops the window timer");

    /* ── narrow and wide, dark and light, all languages: nothing cut, buttons 44 px high ── */
    const wrong = [];
    for (const language of ["en", "el", "de", "es", "it"]) for (const [width, dark] of [[320, true], [390, true], [390, false], [1000, true]]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [name, o] of [["one", {}], ["active", { active: true }], ["summary", { active: true }]]) {
        await card(page, { ...o, locale: { language }, config: { buttons: all, buttons_hidden: [] } });
        await page.evaluate((dark) => { if (!dark) { const h = window.hassOf(); h.themes = { darkMode: false }; c.hass = window.testHass = h; } }, dark);
        await open(page);
        if (name === "summary") { await forget(page); await press(page, '[data-vl="end"]'); await run(page, 400); }
        const bad = await page.evaluate(() => {
          const out = [], b = c.shadowRoot.querySelector("#box"), m = b.querySelector(".msbody"); if (!m) return out;
          if (m.scrollWidth > m.clientWidth + 1) out.push("wide " + m.scrollWidth + ">" + m.clientWidth);
          for (const n of b.querySelectorAll("button")) { const r = n.getBoundingClientRect(); if (r.width < 43.5 || r.height < 43.5) out.push((n.dataset.vl || n.className) + " " + Math.round(r.width) + "x" + Math.round(r.height)); }
          for (const n of b.querySelectorAll(".dk-tile>b")) { const r = n.getBoundingClientRect(); if (r.right > b.getBoundingClientRect().right + 1) out.push("tile clipped " + n.textContent); }
          return out;
        });
        if (bad.length) wrong.push(`${language} ${width} ${dark ? "dark" : "light"} ${name}: ${bad.join("; ")}`); checks++;
      }
    }
    eq(wrong, [], "layout in narrow, normal and wide views");
    eq(lines.filter((l) => l.startsWith("PAGEERROR")), [], "no page error");
    console.log("PASS: valet window (" + checks + " checks)");
  } catch (error) { console.error(error); console.error(lines.slice(-8)); process.exitCode = 1; }
  finally { await browser.close(); server.close(); }
})();
