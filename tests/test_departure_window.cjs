/* Departure, one time (source/companion-departure.js) on the real card bundle, with a small fake backend that answers with the
 * documented shapes (docs/BACKEND_MANUAL.md, "Departure operations"). Nothing here reaches a car: every request is recorded.
 * Run: node tests/test_departure_window.cjs   (FRONTEND_DIR=<dir> tests another built copy)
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
const NOW = Date.UTC(2026, 2, 11, 19, 0) / 1000; /* Wednesday 11 March 2026, 19:00 UTC */
let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; }, eq = (a, b, message) => { assert.deepStrictEqual(a, b, message); checks++; };
const USUAL = { enabled: true, start: "23:00", end: "07:00", until_full: false };

/* One fresh card. o: { config, state (or "ready") with over, view (parts laid over the fake answers), locale, zone, shift, older, fail: {op: text}, ev } */
async function card(page, o = {}) {
  await page.clock.setSystemTime(NOW * 1000);
  await page.evaluate((o) => {
    document.getElementById("w").innerHTML = "";
    window.asked = []; window.services = []; window.subs = []; window.held = []; window.hold = new Set(); window.fail = { ...o.fail }; window.refuse = null; window.other = [];
    const lay = window.lay = (a, b) => { for (const [k, v] of Object.entries(b || {})) a[k] = v && typeof v === "object" && !Array.isArray(v) && a[k] && typeof a[k] === "object" ? lay({ ...a[k] }, v) : v; return a; };
    const now = () => Date.now() / 1000, next = (t) => { const [h, m] = t.split(":").map(Number), d = new Date(); let at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m) / 1000 - (o.shift || 0) * 3600; while (at <= now()) at += 86400; return at; };
    const usual = { enabled: true, start: "23:00", end: "07:00", until_full: false };
    const NONE = { revision: 4, id: null, status: "none", active: false, created: null, departure: null, time: null, ended: null, told: [], busy: false, problem: null,
      charge: { on: false, plan_status: "none", progress: "off", reason: null, action: null, plan: null, target: null, stop_by: null, start: null, ready: null, short: false, level: null, level_at_departure: null, basis: null },
      cabin: { on: false, status: "off", reason: null, temperature: null, start: null, seat: null }, restore: { status: "none", reason: null, plan: null, due: null, attempts: 0, can_restore: false },
      live: { level: 62, level_fresh: true, plugged: true, charging: false, plan: usual, holds: null } };
    const ready = (time = "07:30") => { const at = next(time), night = next("23:00"); return { ...NONE, revision: 5, id: "a1", status: "prepared", active: true, created: now(), departure: at, time,
      charge: { ...NONE.charge, on: true, plan_status: "confirmed", progress: "waiting", action: "temporary", plan: { ...usual, end: "04:10" }, target: 95, stop_by: "end_time", start: night, ready: night + 18600, level: 62, level_at_departure: 95, basis: "history" },
      cabin: { ...NONE.cabin, on: true, status: "planned", temperature: 21, start: at - 900 }, restore: { ...NONE.restore, status: "armed", plan: usual } }; };
    window.state = o.state === "ready" ? lay(ready(), o.over) : lay({ ...NONE }, o.state);
    window.viewOver = o.view || {};
    const view = (d) => {
      const at = next(d.time), night = next("23:00"), start = night < at ? night : now() + 180, target = d.charge.target ?? 95;
      return lay({ now: now(), revision: window.state.revision, departure: at, time: d.time, date: new Date((at + (o.shift || 0) * 3600) * 1000).toISOString().slice(0, 10), ok: true, reason: null, warnings: [],
        charge: { on: d.charge.on, available: true, reason: null, level: 62, level_fresh: true, plugged: true, charging: false, target, target_asked: target, stop_by: "limit", estimate: { basis: "history", minutes: 310, margin_minutes: 28, charges: 4, power_kw: null },
          start, start_reason: "usual", ready: start + 18600, short: false, level_at_departure: target, action: "temporary", why: null, plan: { ...usual, end: "07:30" }, usual_plan: usual, restore_at: at + 300 },
        cabin: { on: d.cabin.on, available: true, reason: null, start: at - 900, end: at, minutes: 15, temperature: d.cabin.temperature ?? 21 },
        seat: { on: d.seat.on, available: d.cabin.on, reason: d.cabin.on ? null : "needs_cabin", level: d.seat.level ?? 2, max_level: 3 } }, window.viewOver);
    };
    const answer = (op, d) => {
      const st = window.state;
      if (op === "departure_get") return { ...st, now: now() };
      if (op === "departure_preview") return view(d);
      const reason = window.refuse || (d.revision !== st.revision ? "stale" : null);
      if (reason) { window.refuse = null; return { accepted: false, reason, ...(op === "departure_prepare" ? { view: view(d) } : {}), ...st, now: now() }; }
      if (op === "departure_prepare") window.state = { ...ready(d.time), revision: st.revision + 1 };
      if (op === "departure_cancel") window.state = { ...st, revision: st.revision + 1, active: false, status: "cancelled", ended: now(), restore: { ...st.restore, status: "pending" } };
      if (op === "departure_restore") window.state = { ...st, revision: st.revision + 1, restore: { ...st.restore, status: d.keep ? "skipped" : "sent", reason: d.keep ? "kept" : null, can_restore: !d.keep } };
      return { accepted: true, reason: null, ...window.state, now: now() };
    };
    const stamp = new Date().toISOString(), st = (id, state, attributes = {}) => [id, { entity_id: id, state: String(state), attributes, last_changed: stamp, last_updated: stamp }];
    const s = Object.fromEntries([...Object.entries({ battery_level: 62, remaining_range: 95, power_status: "off", total_odometer: 2811, ...(o.ev ? {} : { fuel_range: 498, fuel_level: 53 }) }).map(([k, v]) => st("sensor.s05_" + k, v)),
      st("lock.s05_doors", "locked"), st("climate.s05_cabin_climate", "off", { temperature: 21, min_temp: 18, max_temp: 32, target_temp_step: 0.5, hvac_modes: ["off", "heat_cool"], supported_features: 385 }), st("switch.s05_charge_schedule", "on"), st("time.s05_charge_schedule_start", "23:00:00"), st("time.s05_charge_schedule_end", "07:00:00")]);
    const config = { prefix: "s05", ...o.config };
    window.hassOf = (more = {}) => ({
      locale: { language: "en", time_format: "24", ...o.locale }, language: (o.locale || {}).language || "en", user: { id: "a", is_admin: true }, states: s, entities: {}, devices: {}, services: {},
      config: { time_zone: o.zone || "UTC", unit_system: { temperature: "°C", length: "km" } }, themes: { darkMode: true },
      connection: { subscribeMessage: async (fn) => { window.subs.push(fn); return () => {}; } },
      callService: async (...a) => { window.services.push(a); if (a[0] === "climate" && a[1] === "set_temperature" && !a[2]?.hvac_mode) throw Error("The climate is off"); }, callApi: async () => ({}),
      callWS: async (m) => {
        if (String(m.op).startsWith("departure_")) {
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
const settle = async (page) => { await page.evaluate(async () => { for (let i = 0; i < 12; i++) await new Promise((r) => { const k = new MessageChannel(); k.port1.onmessage = r; k.port2.postMessage(0); }); }); };
const run = async (page, ms) => { await page.clock.runFor(ms); await settle(page); };
const render = async (page) => { await page.evaluate(() => { c.hass = window.testHass = window.hassOf(); }); await settle(page); };
const plan = async (page) => { await page.evaluate(() => { c._planSheet = true; c._force(); }); await settle(page); };
const loaded = async (page) => { for (let i = 0; i < 100 && !(await page.evaluate(() => !!c._departure.win?.ctl)); i++) await new Promise((r) => setTimeout(r, 10)); };
const open = async (page) => { await page.evaluate(() => { c._depSheet = true; c._force(); }); await settle(page); await loaded(page); await run(page, 400); };
const press = async (page, selector) => { await page.evaluate((q) => { const n = c.shadowRoot.querySelector("#box " + q); if (!n) throw new Error("not there: " + q); n.focus?.(); n.click(); }, selector); await settle(page); };
const body = (page) => page.evaluate(() => (c.shadowRoot.querySelector("#box [data-dp-body]") || c.shadowRoot.querySelector("#box")).innerText.replaceAll("\u00a0", " ").replaceAll("\u202f", " "));
const names = (page) => page.evaluate(() => asked.map((a) => a[0])), forget = (page) => page.evaluate(() => { asked.length = 0; });
const commands = (page) => page.evaluate(() => asked.filter((a) => !/_(get|preview)$/.test(a[0])).concat(services, other.filter((o) => /plan_set|precondition_(start|stop)|call_service/.test(o))));
const last = (page, op) => page.evaluate((op) => asked.filter((a) => a[0] === op).at(-1)?.[1], op);
const isOpen = (page) => page.evaluate(() => !!c.shadowRoot.querySelector("#sheet.show"));
const enabled = (page, what = "prepare") => page.evaluate((w) => !c.shadowRoot.querySelector(`#box [data-dp=${w}]`).disabled, what);
const has = async (page, text, message) => { const now = await body(page); ok(now.includes(text), (message || "shows") + ": " + JSON.stringify(text) + " in\n" + now); };
const not = async (page, text, message) => { const now = await body(page); ok(!now.includes(text), (message || "does not show") + ": " + JSON.stringify(text) + " in\n" + now); };

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME || undefined });
  const watchdog = setTimeout(() => { console.error("TEST TIMEOUT"); process.exit(1); }, 280000), lines = []; watchdog.unref();
  try {
    /* ── every code's text and the backend's own messages exist in the four dictionaries ── */
    const source = fs.readFileSync(path.join(repo, "source/companion-departure.js"), "utf8"), langs = { window: {} }; vm.createContext(langs);
    for (const code of ["el", "de", "es", "it"]) vm.runInContext(fs.readFileSync(path.join(base, "lang", code + ".js"), "utf8"), langs);
    const dicts = langs.window.__DEEPAL_COMPANION_LANGS, tables = vm.runInNewContext(source.slice(0, source.indexOf("class CompanionDeparture")) + ";[DEP_DENIED,DEP_REASON,DEP_CABIN_REASON,DEP_RESTORE_REASON,DEP_WARNING,DEP_RESULT].flatMap((t)=>Object.values(t))");
    for (const text of [...tables, "The reason is not known.", "This is not possible right now.", "The departure at {0} is over", "Choose a departure time", "Invalid departure settings", "Choose a charging target from 50 to 100 %", "Invalid seat level", "Departure revision missing. Reload before saving.", "You do not have permission to change this vehicle's charge plan"])
      for (const code of ["el", "de", "es", "it"]) ok(dicts[code].dict[text], code + " has " + text);

    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: "en-US", timezoneId: "America/New_York" });
    page.on("pageerror", (e) => lines.push("PAGEERROR " + e.message)); page.on("console", (m) => lines.push(m.text()));
    await page.clock.install({ time: NOW * 1000 });
    await page.goto("http://127.0.0.1:" + server.address().port);
    await page.addScriptTag({ url: "/deepal_companion/frontend/companion-card.js" });

    /* ── the ways in ── */
    await card(page); eq(await names(page), [], "a card with nothing that shows it asks nothing");
    ok(await page.evaluate(() => !c.shadowRoot.querySelector('#actions [data-id="departure"]')), "the button is off by default");
    await plan(page); eq(await names(page), ["departure_get"], "the plan window asks for the state only");
    eq(await page.evaluate(() => c.shadowRoot.querySelector("#box [data-dep-entry]").innerText.trim().split("\n").filter(Boolean)), ["Departure", "Charged and ready when you leave"], "its line in the plan window");
    await press(page, "[data-dep-entry] [data-dp=open]"); await loaded(page); await run(page, 400); await has(page, "Tomorrow I leave at");
    await press(page, "[data-close]"); ok(await page.evaluate(() => c._planSheet && !c._depSheet && !!c.shadowRoot.querySelector("#box [data-plan-save]")), "closing goes back to the charge plan");
    await press(page, "[data-close]"); ok(!(await isOpen(page)), "and then to the card");
    await card(page); await page.evaluate(() => { c._view = "climate"; c._force(); }); await settle(page);
    ok(await page.evaluate(() => { const n = c.shadowRoot.querySelector("#vclim [data-dp=open]"); n?.click(); return !!n; }), "a line in the climate window"); await settle(page); ok(await page.evaluate(() => c._depSheet), "opens it");
    await card(page, { older: true }); await plan(page); eq(await page.evaluate(() => c.shadowRoot.querySelector("#box [data-dep-entry]").innerHTML), "", "an older backend: no line");
    const all = ["lock", "windows", "trunk", "climate", "precondition", "tires", "cabin", "flash", "honk", "find", "location", "departure", "trips"], button = () => page.evaluate(() => c.shadowRoot.querySelector('#actions [data-id="departure"]')?.closest(".cell").textContent ?? null);
    await card(page, { config: { buttons: all, buttons_hidden: [] }, older: true }); eq(await button(), null, "an older backend: no button either");
    await card(page, { config: { buttons: all.slice(0, -2), buttons_hidden: [] } }); eq(await button(), null, "a list saved before the button existed keeps it off");
    await card(page, { config: { buttons_hidden: ["honk"] } }); eq(await button(), null, "and so does a saved list of hidden buttons");
    await card(page, { config: { buttons: all, buttons_hidden: [] }, state: "ready" }); ok((await button()).includes("07:30"), "the button shows the time");
    await page.evaluate(() => c.shadowRoot.querySelector('#actions [data-id="departure"]').click()); await settle(page); ok(await page.evaluate(() => c._depSheet), "the button opens the window"); eq(await commands(page), [], "nothing sent");
    const patch = await page.evaluate(async () => {
      const s = document.createElement("deepal-companion-settings"), got = []; document.getElementById("w").append(s); s.hass = testHass; s.onPatch = (p) => got.push(p);
      s.cfg = __DEEPAL_COMPANION_UI.normalize({ prefix: "s05", buttons: ["lock"], buttons_hidden: ["honk"] });
      const b = s.shadowRoot.querySelector('[data-vis="btn|departure"]'), was = b?.getAttribute("aria-pressed"); b?.click(); s.remove(); return { was, got };
    });
    eq(patch.was, "false", "off in the settings"); ok(patch.got.length === 1 && patch.got[0].buttons.includes("departure") && patch.got[0].buttons_hidden.join() === "honk,trips", "switching it on saves the list with it, and leaves the other optional buttons off");

    /* ── planning: the backend's figures, nothing sent ── */
    await card(page); await open(page);
    for (const text of ["Tomorrow I leave at", "07:30", "Charging to 95%", "Now 62%, needs about 5 hours and 10 minutes", "Estimated from your last 4 charges", "Cabin at 21 °C", "Starts at 07:15, 15 minutes before you leave", "Driver seat", "Off", "Prepare it", "Nothing is sent to the car before you press it."]) await has(page, text);
    eq(await page.evaluate(() => c.shadowRoot.querySelector("#box .dp-line").getAttribute("aria-label")), "Charging 23:00, 95% 04:10, Cabin 07:15", "the time line");
    ok(await page.evaluate(() => c.shadowRoot.querySelector("#box .dk-art").getAttribute("style").includes("departure-bg.webp")), "the picture"); await not(page, "Weekdays", "one time only");
    await forget(page); for (let i = 0; i < 3; i++) await press(page, "[data-dp=time][data-v='1']");
    await has(page, "07:45"); ok(!(await enabled(page)), "no Prepare while the figures are old"); eq(await names(page), [], "waits for the last tap");
    await run(page, 400); eq(await names(page), ["departure_preview"], "one request for three taps"); eq(await last(page, "departure_preview"), { time: "07:45", charge: { on: true }, cabin: { on: true }, seat: { on: false } }, "what it asks"); ok(await enabled(page), "Prepare again");
    await press(page, "[data-dp=time][data-v='-1']"); await has(page, "07:40");
    await page.evaluate(() => { const i = c.shadowRoot.querySelector("#box [data-dp=clock]"); i.value = "20:12"; i.dispatchEvent(new Event("input", { bubbles: true })); }); await run(page, 400); await has(page, "Today I leave at"); await has(page, "20:12");
    await press(page, "[data-dp=time][data-v='1']"); await has(page, "20:15", "a step goes to whole five minutes"); await run(page, 400);
    /* a held button repeats, and stays the same element */
    await page.evaluate(() => { const b = window.heldButton = c.shadowRoot.querySelector("#box [data-dp=time][data-v='1']"); b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true })); }); await run(page, 1200);
    ok(await page.evaluate(() => heldButton.isConnected && c._departure.win.time > "20:40"), "faster while held"); await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointerup")));
    const stopped = await page.evaluate(() => c._departure.win.time); await run(page, 1000); eq(await page.evaluate(() => c._departure.win.time), stopped, "stops with the finger");
    /* the settings of the parts */
    await press(page, "[data-dp=open-charge]"); await has(page, "The car gets this plan: 23:00 to 07:30. Your normal plan (23:00 to 07:00) returns at"); await has(page, "The charger limit stops it at 95%."); await has(page, "reserve of 28 minutes");
    await press(page, "[data-dp=charge-step][data-v='-1']"); await has(page, "90%"); await run(page, 400); eq((await last(page, "departure_preview")).charge, { on: true, target: 90 }, "the target");
    for (let i = 0; i < 12; i++) await page.evaluate(() => c.shadowRoot.querySelector("#box [data-dp=charge-step][data-v='-1']").click());
    await run(page, 400); eq((await last(page, "departure_preview")).charge.target, 50, "never under 50%"); ok(!(await enabled(page, "charge-step")), "the minus is off there");
    await press(page, "[data-dp=open-cabin]"); await press(page, "[data-dp=cabin-step][data-v='1']"); await has(page, "21.5 °C"); await run(page, 400); eq((await last(page, "departure_preview")).cabin, { on: true, temperature: 21.5 }, "half degrees");
    /* the seat is off: the line says so and no level is marked; choosing a level switches it on */
    await press(page, "[data-dp=open-seat]"); eq(await page.evaluate(() => c.shadowRoot.querySelectorAll("#box [data-dp=level][aria-pressed=true]").length), 0, "no level marked while the seat is off");
    await press(page, "[data-dp=level][data-v='2']"); await has(page, "Heating 2"); await run(page, 400); eq((await last(page, "departure_preview")).seat, { on: true, level: 2 }, "a level means heating"); ok(await page.evaluate(() => c.shadowRoot.querySelector("#box [data-dp=on][data-v=seat]").checked), "and its switch is on"); await press(page, "[data-dp=level][data-v='3']"); await run(page, 400); eq((await last(page, "departure_preview")).seat, { on: true, level: 3 }, "the seat");
    await press(page, "[data-dp=on][data-v=cabin]"); await run(page, 400); await has(page, "It starts together with the cabin."); eq((await last(page, "departure_preview")).seat.on, false, "no seat without the cabin");
    await press(page, "[data-dp=on][data-v=cabin]"); await run(page, 400); eq((await last(page, "departure_preview")).seat.on, true, "and the seat comes back with it");
    eq(await commands(page), [], "changing sends nothing"); await render(page); await run(page, 61000); eq(await commands(page), [], "nor do renders and time");
    /* late answers */
    await page.evaluate(() => { hold.add("departure_preview"); }); await press(page, "[data-dp=time][data-v='1']"); await run(page, 400); await press(page, "[data-dp=time][data-v='1']"); await run(page, 400);
    const newest = await page.evaluate(() => c._departure.win.time); eq(await page.evaluate(() => held.length), 2, "two answers on the way");
    await page.evaluate(() => { hold.clear(); viewOver = { charge: { level: 11 } }; held[1](); }); await settle(page); await page.evaluate(() => { viewOver = { charge: { level: 99 } }; held[0](); }); await settle(page);
    await has(page, "Now 11%", "the newest answer stays"); eq(await page.evaluate(() => c._departure.win.view.time), newest, "for the newest time");
    /* close: no timer, no request, late answers dropped */
    await page.evaluate(() => { hold.add("departure_preview"); held.length = 0; }); await press(page, "[data-dp=time][data-v='1']"); await run(page, 400); await press(page, "[data-close]"); await has(page, "Discard your changes?"); await press(page, "[data-sheet=yes]"); ok(!(await isOpen(page)), "closed");
    await page.evaluate(() => { hold.clear(); held.forEach((r) => r()); }); await settle(page); await forget(page); await run(page, 400000); eq(await names(page), [], "a closed window asks nothing"); eq(await commands(page), [], "closing sends nothing");
    await open(page); await page.evaluate(() => { window.gone = c; c.remove(); asked.length = 0; }); await run(page, 200000); eq(await names(page), [], "a removed card asks nothing");
    await page.evaluate(() => { document.getElementById("w").append(gone); gone.hass = testHass; }); await settle(page); await run(page, 400); ok((await names(page)).includes("departure_preview"), "back on the page it reads again"); eq(await commands(page), [], "a reconnect sends nothing");

    /* ── prepare ── */
    await card(page); await open(page); await press(page, "[data-dp=on][data-v=seat]"); await run(page, 400); await forget(page);
    await page.evaluate(() => { hold.add("departure_prepare"); const b = c.shadowRoot.querySelector("#box [data-dp=prepare]"); b.click(); b.click(); c.shadowRoot.querySelector("#box [data-dp=prepare]").click(); }); await settle(page); await has(page, "Sending…");
    ok(!(await page.evaluate(() => c._confirm)), "no question: like Save of the charge plan and Start of Preconditioning"); await page.evaluate(() => { hold.clear(); held.forEach((r) => r()); }); await settle(page);
    eq(await commands(page), [["departure_prepare", { time: "07:30", charge: { on: true }, cabin: { on: true }, seat: { on: true }, revision: 4, departure: Date.UTC(2026, 2, 12, 7, 30) / 1000 }]], "one request with the preview's day and revision");
    for (const text of ["All set for", "07:30", "The charge plan was sent", "23:00 to 04:10, the car confirmed it", "The cable is plugged in", "62%, waits for 23:00", "Cabin at 21 °C", "Starts at 07:15", "After the departure", "Your normal plan returns, 23:00 to 07:00", "Change the time", "Cancel the departure"]) await has(page, text);
    eq(await page.evaluate(() => c.shadowRoot.querySelector("#box .ver").textContent), "Tomorrow at 07:30", "the header says when");
    /* live, and calm */
    await forget(page); await page.evaluate(() => { lay(state, { status: "charging", charge: { progress: "charging" }, live: { level: 70, charging: true } }); }); await run(page, 20100); eq(await names(page), ["departure_get"], "about every 15 s"); await has(page, "The car is charging"); await has(page, "70%, ready at about 04:10");
    await run(page, 2000); await page.evaluate(() => { lay(state, { cabin: { status: "on" } }); subs.forEach((f) => f({ vehicle_id: "car", revision: 77 })); }); await settle(page); await render(page); await has(page, "The climate is on", "at once when the backend reports a change");
    /* change the time, and leave it */
    await forget(page); await press(page, "[data-dp=edit]"); await run(page, 400); eq(await last(page, "departure_preview"), { time: "07:30", charge: { on: true, target: 95 }, cabin: { on: true, temperature: 21 }, seat: { on: false } }, "starts from what is prepared");
    await press(page, "[data-dp=back]"); await has(page, "The charge plan was sent");
    await press(page, "[data-dp=edit]"); await press(page, "[data-dp=time][data-v='1']"); await run(page, 400); await press(page, "[data-dp=prepare]"); eq((await commands(page)).length, 1, "a new prepare"); eq((await commands(page))[0][1].revision, 5, "on the present revision"); await has(page, "07:35");
    await forget(page); await press(page, "[data-dp=cancel]"); await has(page, "Cancel the departure?"); await has(page, "Tomorrow at 07:35"); await run(page, 5200); await has(page, "Cancel the departure?", "a refresh does not paint over the question");
    await press(page, ".lksw [data-close]"); await has(page, "All set for"); eq(await commands(page), [], "No sends nothing and shows the departure again");
    await press(page, "[data-dp=cancel]"); await run(page, 8100); await has(page, "Confirmation expired"); await press(page, "[data-close]"); eq(await commands(page), [], "a question left open sends nothing");
    await press(page, "[data-dp=cancel]"); await page.evaluate(() => { const b = c.shadowRoot.querySelector("#box [data-sheet=yes]"); b.click(); b.click(); }); await settle(page); eq(await commands(page), [["departure_cancel", { revision: 6 }]], "one cancel, after Yes"); await run(page, 400);
    await has(page, "The departure at 07:35 was cancelled"); await has(page, "Your normal plan goes back soon, 23:00 to 07:00"); await has(page, "Prepare it");

    /* ── closing with changes that are not prepared asks first ── */
    const top = () => page.evaluate(() => c._topSheet()), esc = async () => { await page.keyboard.press("Escape"); await settle(page); };
    await card(page); await open(page); await esc(); eq(await top(), null, "nothing changed: it just closes");
    await open(page); await press(page, "[data-dp=time][data-v='1']"); await run(page, 400); await forget(page); await esc(); eq(await top(), "_confirm"); await has(page, "Discard your changes?");
    await run(page, 9000); await has(page, "Discard your changes?", "this question does not expire"); await press(page, ".lksw [data-close]"); eq(await top(), "_depSheet"); eq(await page.evaluate(() => c.shadowRoot.querySelector("#box input[type=time]").value), "07:35", "No keeps the choice");
    await page.evaluate(() => c.shadowRoot.querySelector("#box .hd [data-close]").click()); await settle(page); eq(await top(), "_confirm", "x asks as well"); await press(page, "[data-sheet=yes]"); eq(await top(), null, "Yes closes"); eq(await commands(page), [], "and nothing was sent");
    await open(page); eq(await page.evaluate(() => c.shadowRoot.querySelector("#box input[type=time]").value), "07:30", "the next opening starts afresh"); await esc();

    /* ── refused ── */
    await card(page); await open(page); await page.evaluate(() => { state.revision = 9; }); await press(page, "[data-dp=prepare]"); await run(page, 400); await has(page, "Something changed in the meantime."); eq((await commands(page)).length, 1, "stale: not sent again");
    await press(page, "[data-dp=prepare]"); eq((await commands(page))[1][1].revision, 9, "the next press has the new revision"); await has(page, "All set for");
    for (const [code, text] of [["busy", "Another command is still running."], ["time_changed", "This time is on another day by now."], ["too_soon", "This is too soon."], ["plan_pending", "The car has not answered the last plan yet."], ["brand_new_code", "This is not possible right now."]]) {
      await card(page); await open(page); await page.evaluate((code) => { refuse = code; }, code); await press(page, "[data-dp=prepare]"); await run(page, 400);
      await has(page, text, code); await not(page, code, "no raw code"); ok(await enabled(page), code + ": can be pressed again"); eq((await commands(page)).length, 1, code + ": one request");
    }
    await card(page); await open(page); await page.evaluate(() => { fail.departure_prepare = { code: 3 }; }); await forget(page); await press(page, "[data-dp=prepare]"); await run(page, 400);
    await has(page, "Connection to Home Assistant was lost. Try again."); eq((await commands(page)).length, 1, "a lost answer is not sent again"); ok((await names(page)).includes("departure_get"), "the state is read instead");
    await card(page, { fail: { departure_prepare: "You do not have permission to change this vehicle's charge plan" }, locale: { language: "el" } }); await open(page); await press(page, "[data-dp=prepare]"); await run(page, 400); await has(page, "Δεν έχεις άδεια να αλλάζεις το πρόγραμμα φόρτισης");

    /* ── states of the plan window ── */
    const shows = async (name, o, texts, can, more) => { await card(page, o); await open(page); for (const text of texts) await has(page, text, name); if (can !== undefined) eq(await enabled(page), can, name + ": Prepare"); if (more) await more(); eq(await commands(page), [], name + ": sends nothing"); };
    const checked = (part) => page.evaluate((p) => { const i = c.shadowRoot.querySelector(`#box [data-dp=on][data-v=${p}]`); return i && [i.checked, i.disabled]; }, part);
    await shows("older backend", { older: true }, ["Restart Home Assistant to load the updated Companion backend"]);
    await shows("connection lost", { fail: { departure_get: { code: 3 }, departure_preview: { code: 3 } } }, ["Connection to Home Assistant was lost. Try again."], undefined, async () => { await page.evaluate(() => { fail = {}; }); await press(page, "[data-dp=retry]"); await run(page, 400); await has(page, "Charging to 95%"); });
    for (const [code, text] of [["no_plan", "This vehicle has no charge plan."], ["plan_locked", "This plan was set in the Deepal app or in the car."], ["permission", "You do not have permission to change the charge plan."], ["plan_entities", "Home Assistant does not have all parts"]])
      await shows(code, { view: { charge: { available: false, reason: code } } }, [text], true, async () => { eq(await checked("charge"), [false, true], code + ": charging is off"); eq((await last(page, "departure_preview")).charge.on, false, "and not asked for"); });
    for (const [code, text] of [["plan_unavailable", "not available right now"], ["plan_unclear", "cannot be read completely"], ["usual_not_restorable", "could not be put back later"], ["clock_change", "The clocks change at that time"], ["plan_pending", "The car has not answered"], ["restore_first", "Decide about it first"], ["something_new", "This is not possible right now."]])
      await shows(code, { view: { ok: false, reason: code, charge: { available: false, reason: code } } }, [text, "Switch charging off to prepare only the cabin."], false, async () => not(page, code));
    await shows("no climate", { view: { cabin: { available: false, reason: "no_climate" } } }, ["The climate of this car is not available."], true, async () => eq(await checked("cabin"), [false, true], "the cabin is off"));
    await shows("no permission for the climate", { view: { cabin: { available: false, reason: "permission" } } }, ["You do not have permission to control this vehicle's climate"], true);
    await shows("no seat heating, electric car", { ev: true, view: { seat: { available: false, reason: "no_seat_heating", level: null, max_level: 0 } } }, ["Cabin at"], true, async () => not(page, "Driver seat"));
    await shows("too soon", { view: { ok: false, reason: "too_soon" } }, ["This is too soon."], false);
    await shows("nothing to do", { view: { ok: false, reason: "nothing_to_do" } }, ["There is nothing to prepare"], false);
    await shows("newer store", { state: { problem: "store_newer" }, view: { ok: false, reason: "store_newer" } }, ["newer Companion version"], false);
    await shows("not enough time, no cable", { view: { warnings: ["short", "not_plugged"], charge: { short: true, ready: null, level_at_departure: 78, start_reason: "now", plugged: false } } }, ["There is not enough time for 95%. At 07:30 it will be about 78%.", "Charging as far as it gets", "Starts right away, up to about 78%", "The cable is not plugged in"], true, async () => ok(await page.evaluate(() => !c.shadowRoot.querySelector("#box .dp-line")), "no time line then"));
    await shows("level unknown", { view: { warnings: ["level_unknown", "plug_unknown", "target_not_kept"], charge: { level: null, ready: null, stop_by: "departure", estimate: { basis: "none", minutes: null, margin_minutes: null, charges: 0 } } } }, ["The battery level is not known, so there is no estimate.", "Is the cable plugged in?", "it can go above 95%"], true);
    await shows("no earlier charge", { view: { charge: { estimate: { basis: "none", minutes: null } } } }, ["There is no earlier charge to estimate the time from."], true);
    await shows("from the power", { view: { charge: { estimate: { basis: "power", power_kw: 6.61 } } } }, ["Estimated from the charger's power, 6.6 kW"], true);
    await shows("a household socket", { view: { charge: { estimate: { basis: "default", power_kw: 2.07 } } } }, ["Estimated for a household socket"], true);
    await shows("one charge", { view: { charge: { estimate: { charges: 1 } } } }, ["Estimated from your last charge"], true);
    await shows("already there", { view: { charge: { level: 96, why: "already_there", action: "none", start: null, ready: null, plan: null } } }, ["The battery is already at 96%."], true);
    await shows("other warnings", { view: { warnings: ["level_old", "target_limited", "stops_by_time", "battery_low", "clock_change", "time_moved", "never_seen"] } }, ["The battery level is from an earlier reading.", "A limit of the car or the charger stops it at 95%.", "The end of the plan stops it", "The battery is low, so the cabin may not start.", "The clocks change before this departure.", "this time becomes 07:30", "Something about this departure is uncertain."], true, async () => not(page, "never_seen"));
    await card(page); await page.evaluate(() => { hold.add("departure_get"); c._depSheet = true; c._force(); }); await settle(page); ok(await page.evaluate(() => !!c.shadowRoot.querySelector("#box .tr-wait")), "loading");

    /* ── states after preparing and after the end ── */
    const set = (name, over, texts, more) => shows(name, { state: "ready", over }, texts, undefined, more);
    await set("sending", { charge: { plan_status: "sending" } }, ["The charge plan is being sent"]);
    await set("sent", { charge: { plan_status: "sent" } }, ["waiting for the car to confirm"]);
    await set("unconfirmed", { charge: { plan_status: "sent", reason: "unconfirmed" } }, ["the car has not confirmed it", "Departure at"]);
    await set("usual", { charge: { plan_status: "usual" }, restore: { status: "none", plan: null } }, ["Your normal plan fits"], async () => not(page, "After the departure"));
    await set("no plan needed", { charge: { plan_status: "none" } }, ["No charge plan is needed"]);
    await set("failed", { charge: { plan_status: "failed", reason: "send_failed", progress: "off" }, restore: { status: "pending", can_restore: true } }, ["The charge plan was not sent", "Put my normal plan back"]);
    await set("own plan", { charge: { plan_status: "yours", progress: "yours", reason: "changed_by_person" }, restore: { status: "skipped", reason: "changed_by_person", plan: null } }, ["Your own charge plan stays", "You changed the plan yourself, so yours stays."]);
    await set("no cable", { live: { plugged: false } }, ["The cable is not plugged in", "Departure at"]);
    await set("charged", { charge: { progress: "charged", reached_at: NOW - 600 }, live: { level: 95 } }, ["The battery is ready", "95%, since 18:50"]);
    for (const [status, reason, text] of [["starting", null, "Starting now, driver seat 2"], ["on", null, "The climate is on"], ["skipped", "already_on", "It was not started. The climate was already on"], ["skipped", "battery_low", "The battery was too low."], ["stopped", "stopped_by_person", "You switched the climate off."], ["failed", "not_confirmed", "The car did not confirm the start."], ["missed", "too_late", "The time to start it had passed."], ["failed", "odd_reason", "The reason is not known."], ["odd_status", null, "Its state is not known."]])
      await set("cabin " + status + " " + reason, { cabin: { status, reason, seat: 2 } }, [text], async () => not(page, "odd_"));
    const ended = (status, restore) => ({ state: { active: false, status, time: "18:30", departure: NOW - 1800, ended: NOW - 1800, revision: 8, restore: { plan: USUAL, ...restore } } });
    await shows("done", ended("done", { status: "done", plan: null }), ["The departure at 18:30 was prepared", "Your normal plan is back.", "Prepare it"], true);
    await shows("expired", ended("expired", { status: "sent", can_restore: true }), ["Home Assistant was off at the departure at 18:30", "is being put back"]);
    await shows("ended otherwise", ended("odd_end", { status: "odd_restore" }), ["The departure at 18:30 is over", "Check the charge plan of the car."], undefined, async () => not(page, "odd_"));
    const failed = ended("done", { status: "failed", reason: "gave_up", can_restore: true });
    for (const [reason, text] of [["gave_up", "The car did not accept it."], ["differs", "The car has another plan now."], ["unreadable", "The car's plan cannot be read."]]) await shows(reason, ended("done", { status: "failed", reason, can_restore: true }), ["Your normal plan was not put back, 23:00 to 07:00. " + text, "Keep the car's plan"]);
    await card(page, failed); await open(page); await press(page, "[data-dp=restore]"); eq(await commands(page), [["departure_restore", { revision: 8 }]], "put it back"); await has(page, "Your normal plan is being put back, 23:00 to 07:00");
    await card(page, failed); await open(page); await press(page, "[data-dp=keep]"); eq(await commands(page), [["departure_restore", { revision: 8, keep: true }]], "keep the car's"); await has(page, "The car's plan stays, as you chose.");

    /* ── clocks, zones, numbers ── */
    await card(page, { locale: { language: "en", time_format: "12" } }); await open(page); await has(page, "Starts at 7:15 AM"); eq(await page.evaluate(() => c.shadowRoot.querySelector("#box [data-dp=clock]").value), "07:30", "the field keeps the machine value"); eq((await last(page, "departure_preview")).time, "07:30", "and so does the request");
    await card(page, { locale: { language: "el", time_format: "12" } }); await open(page); await press(page, "[data-dp=open-charge]"); await has(page, "7:35 π.μ."); await not(page, "..", "one full stop after a time");
    await card(page, { zone: "Europe/Athens", shift: 2, locale: { time_zone: "server" } }); await open(page); await has(page, "Starts at 07:15"); await not(page, "time zone of Home Assistant");
    await card(page, { zone: "Europe/Athens", shift: 2, locale: { time_zone: "local" } }); await open(page); await has(page, "Starts at 07:15", "a phone in New York still plans in the car's zone"); await has(page, "Times are in the time zone of Home Assistant, Europe/Athens.");
    await card(page, { locale: { number_format: "decimal_comma" }, view: { cabin: { temperature: 21.5 } } }); await open(page); await has(page, "Cabin at 21,5 °C");

    /* ── keyboard, screen reader ── */
    await card(page); await open(page); await page.evaluate(() => c.shadowRoot.querySelector("#box [data-dp=open-charge]").focus()); await page.keyboard.press("Enter"); await settle(page);
    eq(await page.evaluate(() => [c.shadowRoot.activeElement.dataset.dp, c.shadowRoot.activeElement.getAttribute("aria-expanded")]), ["open-charge", "true"], "the focus stays on the line that opened");
    eq(await page.evaluate(() => [c.shadowRoot.querySelector("#box").getAttribute("aria-label"), c.shadowRoot.querySelector("#box [data-s=say]").getAttribute("role"), c.shadowRoot.querySelector("#box [data-dp=clock]").getAttribute("aria-label")]), ["Departure", "status", "Departure time"], "names and live region");
    await page.keyboard.press("Escape"); await settle(page); ok(!(await isOpen(page)), "Escape closes");

    /* ── five languages, narrow, usual and wide: nothing cut, one-line labels, 44 px, no English left ── */
    const english = /\b(charging|cabin|departure|starts|leave|estimated|tomorrow|normal plan|the car)\b/i, late = { view: { warnings: ["short", "not_plugged"], charge: { short: true, ready: null, level_at_departure: 78, start_reason: "now" } } }, wrong = [];
    for (const language of ["en", "el", "de", "es", "it"]) for (const [width, time_format] of [[296, "12"], [390, "24"], [430, "24"], [1000, "24"]]) {
      await page.setViewportSize({ width, height: 844 });
      for (const [name, o] of [["plan", {}], ["late", late], ["set", { state: "ready" }], ["restore", failed]]) {
        await card(page, { ...o, locale: { language, time_format } }); await open(page); if (name !== "set") await press(page, "[data-dp=open-charge]");
        const bad = await page.evaluate(() => {
          const out = [], b = c.shadowRoot.querySelector("#box"), m = b.querySelector(".msbody"); if (m.scrollWidth > m.clientWidth + 1) out.push("wide " + m.scrollWidth + ">" + m.clientWidth);
          for (const n of b.querySelectorAll("button,.dk-tg,label")) { const r = (n.matches(".dp-x") ? n.closest(".dk-row") : n).getBoundingClientRect(); if (r.width < 43.5 || r.height < 43.5) out.push((n.dataset.dp || n.className) + " " + Math.round(r.width) + "x" + Math.round(r.height)); }
          const one = (n) => { const r = document.createRange(); r.selectNodeContents(n); if (new Set([...r.getClientRects()].filter((x) => x.width > 1).map((x) => Math.round(x.top / 6))).size > 1) out.push("two lines: " + n.textContent); };
          for (const n of b.querySelectorAll(".dk-go>span,.dp-lab b,.dk-clock>small,.hd h3")) one(n);
          for (const x of b.querySelectorAll(".dk-x")) if (innerWidth > 330 || !x.closest("[data-s=last]")) one(x.firstChild); /* the result is a sentence: it may wrap on the narrowest phone */
          const labels = [...b.querySelectorAll(".dp-lab>span")].map((n) => n.getBoundingClientRect()), box = b.querySelector(".dp-line")?.getBoundingClientRect();
          labels.forEach((r, i) => { if (i && r.left < labels[i - 1].right + 2) out.push("labels touch"); if (r.left < box.left || r.right > box.right) out.push("label outside"); });
          for (const n of b.querySelectorAll("*")) if (["uppercase", "capitalize"].includes(getComputedStyle(n).textTransform)) out.push("capitals " + n.className);
          return out;
        });
        if (bad.length) wrong.push(`${language} ${width} ${name}: ${bad.join("; ")}`); checks++;
        if (language !== "en") { const text = await body(page), left = english.exec(text); if (left) wrong.push(`${language} ${name}: English "${left[0]}"`); checks++; }
      }
    }
    eq(wrong, [], "layout and languages");
    eq(lines.filter((l) => l.startsWith("PAGEERROR")), [], "no page error");
    console.log("PASS: departure window (" + checks + " checks)");
  } catch (error) { console.error(error); console.error(lines.slice(-6)); process.exitCode = 1; }
  finally { await browser.close(); server.close(); }
})();
