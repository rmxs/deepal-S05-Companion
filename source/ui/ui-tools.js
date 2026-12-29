/* ───── Shared UI tools (card + settings) — whatever is used in 2+ places lives here ───── */
const UI = {
  /* Minutes of the day from "HH:MM" (or "HH:MM:SS"), null when it is not a time; and back, wrapping at midnight. Wall-clock
     arithmetic only: the zone and daylight saving stay with the backend and the car. */
  toMinutes(hhmm) { const [h, m] = String(hhmm || "").split(":").map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null; },
  fromMinutes(minutes) { const v = ((Math.round(minutes) % 1440) + 1440) % 1440; return String(Math.floor(v / 60)).padStart(2, "0") + ":" + String(v % 60).padStart(2, "0"); },
  /* Local clock time HH:MM. */
  /* A time of day in the effective Home Assistant time format when the shared formatter and hass are available;
     otherwise the old local HH:MM fallback. */
  clock(d, hass) {
    const date = d instanceof Date ? d : new Date(Number(d));
    if (!Number.isFinite(date.getTime())) return "";
    try { const out = window.__DEEPAL_COMPANION_UI?.format?.(hass)?.hm?.(date.getTime()); if (out && out !== "—") return out; } catch (_) { /* fallback below */ }
    return UI.fromMinutes(date.getHours() * 60 + date.getMinutes());
  },
  /* Remaining charge time as "H:MM". The car's text sensor already says "22:53"; some setups give plain minutes ("1373"), which are turned into hours and minutes here. Anything else is returned unchanged. */
  leftHm(raw) {
    const t = String(raw ?? "").trim();
    if (/^\d+:\d{1,2}/.test(t)) return t;
    if (/^\d+(\.\d+)?$/.test(t)) { const m = Math.round(Number(t)); return Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0"); }
    return raw ?? "";
  },
  /* ── Charge Target policy: ONE place for the rules (Off, the standard steps, the fine steps, full). ──
     The backend is authoritative (const.SETTING_CONSTRAINTS, delivered as config.constraints.charge_target); every
     helper below takes that object as an optional last argument and falls back to the built-in copy only for an older
     backend that does not send it. Nothing else in the frontend may hardcode 50, 95 or the step sizes. */
  chargeTargetPolicy(raw) {
    const f = { off: 0, min: 50, max: 100, step: 5, fine_from: 95, fine_step: 1 }, r = raw && typeof raw === "object" ? raw : {};
    const num = (key, ok) => (Number.isFinite(r[key]) && ok(r[key]) ? Number(r[key]) : f[key]);
    const p = { off: num("off", v => v >= 0), min: num("min", v => v > 0), max: num("max", v => v > 0), step: num("step", v => v >= 1), fine_from: num("fine_from", v => v > 0), fine_step: num("fine_step", v => v >= 1) };
    /* an inconsistent contract (min above max, a fine boundary outside the range) falls back as a whole */
    return p.min < p.max && p.fine_from >= p.min && p.fine_from <= p.max ? p : { ...f };
  },
  /* The stored Companion charging target as it acts: 0 (off), 1–99 (including a value saved by an older version),
     or 100 (full, never an early stop). A new save uses the canonical policy. */
  chargeTargetValue(raw, policy) {
    const p = UI.chargeTargetPolicy(policy);
    /* like the backend: only a whole number counts (text, booleans and fractions are stored as Off) */
    return typeof raw === "number" && Number.isInteger(raw) && raw >= p.off && raw <= 100 ? raw : p.off;
  },
  /* True when a NEW save accepts the value: Off, the standard steps up to the fine boundary, every fine step above it. */
  chargeTargetValid(raw, policy) {
    const p = UI.chargeTargetPolicy(policy), v = raw;
    if (typeof v !== "number" || !Number.isFinite(v)) return false;
    if (v === p.off) return true;
    return Number.isInteger(v) && v >= p.min && v <= p.max && (v >= p.fine_from ? (v - p.fine_from) % p.fine_step === 0 : (v - p.min) % p.step === 0);
  },
  /* True for a working limit that the old range allowed but a new save refuses (45, 77, 91, …). */
  chargeTargetLegacy(raw, policy) {
    const p = UI.chargeTargetPolicy(policy), v = UI.chargeTargetValue(raw, p);
    return v > p.off && v < 100 && !UI.chargeTargetValid(v, p);
  },
  /* The highest accepted target: the last fine step that does not pass the maximum. */
  chargeTargetTop(p) { return p.fine_from + Math.floor((p.max - p.fine_from) / p.fine_step) * p.fine_step; },
  /* The slider has one extra stop below the lowest target: Off. Its position is derived, never typed in. */
  chargeTargetOffPos(policy) { const p = UI.chargeTargetPolicy(policy); return p.min - p.step; },
  /* The position of the range input for a target: Off sits on the Off stop, a canonical target on itself, a legacy
     target on the next standard step (the ring and the number keep showing the stored value). */
  chargeTargetSliderValue(target, policy) {
    const p = UI.chargeTargetPolicy(policy), v = UI.chargeTargetValue(target, p);
    if (v === p.off) return UI.chargeTargetOffPos(p);
    if (UI.chargeTargetValid(v, p)) return v;
    return Math.min(p.fine_from, Math.max(p.min, p.min + Math.ceil((v - p.min) / p.step) * p.step));
  },
  /* The nearest value a new save accepts, for any slider position (the Off stop and everything below it is Off). */
  chargeTargetSnap(raw, policy) {
    const p = UI.chargeTargetPolicy(policy), v = Number(raw);
    if (raw === null || raw === "" || !Number.isFinite(v) || v < p.min - p.step / 2) return p.off;
    if (v >= p.fine_from) return Math.min(UI.chargeTargetTop(p), p.fine_from + Math.round((v - p.fine_from) / p.fine_step) * p.fine_step);
    return Math.min(p.fine_from, Math.max(p.min, p.min + Math.round((v - p.min) / p.step) * p.step));
  },
  /* The next (dir 1) or previous (dir -1) value a new save accepts; below the lowest target the value is Off. */
  chargeTargetStep(raw, dir, policy) {
    const p = UI.chargeTargetPolicy(policy), v = UI.chargeTargetValue(raw, p);
    if (dir > 0) {
      if (v < p.min) return p.min;
      if (v >= p.fine_from) return Math.min(UI.chargeTargetTop(p), p.fine_from + (Math.floor((v - p.fine_from) / p.fine_step) + 1) * p.fine_step);
      return Math.min(p.fine_from, p.min + (Math.floor((v - p.min) / p.step) + 1) * p.step);
    }
    if (v <= p.min) return p.off;
    if (v > p.fine_from) return Math.max(p.fine_from, p.fine_from + (Math.ceil((v - p.fine_from) / p.fine_step) - 1) * p.fine_step);
    return Math.max(p.min, p.min + (Math.ceil((v - p.min) / p.step) - 1) * p.step);
  },
  /* Charging target (advisory). Returns the goal, whether it is already reached and, while charging, an estimated time to reach it. The estimate assumes the car's remaining time runs to 100 % at a steady rate; charging slows near the top, so it is never a promise. Null when no goal is set. */
  chargeTarget(battery, charging, remaining, target, now = Date.now()) {
    const goal = UI.chargeTargetValue(target), pct = Number(battery), m = /^(\d+):(\d{1,2})/.exec(String(UI.leftHm(remaining) || ""));
    if (!goal || battery === null || battery === undefined || !Number.isFinite(pct)) return null;
    const level = Math.min(100, Math.max(0, pct)), reached = level >= goal;
    let eta = null;
    if (charging && !reached && level < 100 && m) {
      const minutes = (Number(m[1]) * 60 + Number(m[2])) * (goal - level) / (100 - level);
      if (minutes > 0) eta = new Date(now + minutes * 60000);
    }
    return { goal, reached, eta };
  },
  /* When this charge ends, the one answer for every place that shows it: at the charging target while one under 100 % is still
     ahead, else at 100 %. pct: the level it ends at; minutes: how long still (null when the car does not say); eta: the moment. */
  chargeEnd(battery, charging, remaining, target, now = Date.now()) {
    const tg = UI.chargeTarget(battery, charging, remaining, target, now), m = /^(\d+):(\d{1,2})/.exec(String(UI.leftHm(remaining) || ""));
    if (tg && tg.goal < 100 && tg.eta) return { pct: tg.goal, minutes: Math.max(1, Math.round((tg.eta - now) / 60000)), eta: tg.eta };
    const minutes = m ? Number(m[1]) * 60 + Number(m[2]) : 0, level = battery === null || battery === undefined || battery === "" ? NaN : Number(battery);
    return { pct: 100, minutes: minutes > 0 ? minutes : null, eta: charging && minutes > 0 && level < 100 ? new Date(now + minutes * 60000) : null };
  },
  /* "#rrggbb" → "r,g,b" (or the default d) */
  hex2rgb(h, d) { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || "").trim()); return m ? [0, 2, 4].map((i) => parseInt(m[1].substr(i, 2), 16)).join(",") : d; },

  /* The choice bars and the one sliding highlight (.vpill) behind the chosen button; its look is in companion-shared.css, which
     names the same bars. A page calls UI.slide(root) once; a bar needs no call of its own. */
  BARS: ".seg,.tabs,.dk-seg,.studio-switch,.health-seg,.cc-tabs,.en-cost-tabs",
  bars(node) { const list = [...node.querySelectorAll(UI.BARS)]; if (node.matches?.(UI.BARS)) list.unshift(node); return list; },
  /* Watches one style root: new bars, a changed choice and a bar that is drawn again (it slides from where the removed one was).
     Runs before the next paint. Attributes are watched only inside the bars. */
  slide(root) {
    if (!root || root._slide || typeof MutationObserver !== "function") return;
    const see = (bar) => { mo.observe(bar, { subtree: true, attributes: true, attributeFilter: ["class", "aria-pressed", "aria-selected"] }); UI.pill(bar); };
    const mo = root._slide = new MutationObserver((records) => {
      const bars = new Set(), added = new Set(), gone = new Map();
      for (const r of records) {
        if (r.type === "attributes") { const bar = r.target.closest(UI.BARS); if (bar) bars.add(bar); continue; }
        if (r.target.matches?.(UI.BARS)) bars.add(r.target);
        for (const n of r.removedNodes) if (n.nodeType === 1) for (const bar of UI.bars(n)) if (bar._pos) gone.set(UI.pillKey(bar), bar._pos);
        for (const n of r.addedNodes) if (n.nodeType === 1) for (const bar of UI.bars(n)) added.add(bar);
      }
      for (const bar of bars) if (bar.isConnected) UI.pill(bar);
      for (const bar of added) if (bar.isConnected) { UI.pill(bar, gone.get(UI.pillKey(bar))); see(bar); }
    });
    mo.observe(root, { childList: true, subtree: true });
    UI.bars(root).forEach(see);
  },
  /* Lays the highlight under the chosen button. prev = the place in the previous drawing: it starts there and slides. now = no slide. */
  pill(box, prev, now) {
    /* if the size of the bar or a button changes (appearance, translation, font) we measure again without animation */
    if (!box._ro && typeof ResizeObserver === "function") { box._ro = new ResizeObserver(() => UI.pill(box, null, true)); box._rs = new WeakSet(); }
    if (box._ro) for (const el of [box, ...box.querySelectorAll(":scope > button")]) if (!box._rs.has(el)) { box._rs.add(el); box._ro.observe(el); }
    const on = box.querySelectorAll(":scope > button:is(.on,[aria-pressed=true],[aria-selected=true])"), ab = on[0];
    let p = box.querySelector(":scope > .vpill");
    if (on.length !== 1) { p?.remove(); if (box.classList.contains("hp")) box.classList.remove("hp"); box._pg = ""; box._pos = null; return; }
    if (!box.classList.contains("hp")) box.classList.add("hp"); /* before anything is measured: it makes the bar the frame of the places below, and the button never shows its own fill */
    if (!ab.offsetWidth) { box._pg = ""; return; }
    const at = { x: ab.offsetLeft, y: ab.offsetTop, w: ab.offsetWidth, h: ab.offsetHeight }, key = `${at.x}/${at.y}/${at.w}/${at.h}`, fresh = !p;
    if (!fresh && box._pg === key) return;
    if (fresh) { p = document.createElement("i"); p.className = "vpill"; p.setAttribute("aria-hidden", "true"); box.appendChild(p); }
    const set = (g) => { p.style.width = `${g.w}px`; p.style.height = `${g.h}px`; p.style.transform = `translate(${g.x}px, ${g.y}px)`; };
    if (fresh || now || !box._pg) {
      p.style.transition = "none"; p.style.borderRadius = getComputedStyle(ab).borderRadius;
      set((fresh && !now && (prev || box._pos)) || at);
      void p.offsetWidth; p.style.transition = "";
    }
    set(at); box._pg = key; box._pos = at;
  },
  /* the same bar in two drawings: its classes, its name and the data of its first button */
  pillKey(box) { return [...box.classList].filter((c) => c !== "hp").concat(box.getAttribute("aria-label") || "", Object.values(box.querySelector(":scope > button")?.dataset || {})).join("|"); },
  /* before a root is rebuilt: the places of the highlights; after render: pillApply */
  pillSnap(root) { return new Map(UI.bars(root).filter((b) => b._pos).map((b) => [UI.pillKey(b), b._pos])); },
  pillApply(root, snap) { UI.bars(root).forEach((b) => UI.pill(b, snap && snap.get(UI.pillKey(b)))); },
  /* a spring set by damping ratio (z) and response time in seconds (r): it always continues from the current
     position and speed, so an animation can be interrupted or taken over by a finger at any moment */
  spring(paint, alive) {
    const s = { x: 0, v: 0, to: 0, z: 1, r: 0.35, run: false, t: 0, done: null };
    const tick = (t) => {
      if (!s.run) return;
      if (alive && !alive()) { s.run = false; const d = s.done; s.done = null; if (d) d(); return; } /* removed from the page: stop and let go */
      const dt = Math.min(0.05, (t - s.t) / 1000); s.t = t;
      const w = (2 * Math.PI) / Math.max(0.05, s.r), k = w * w, c = 2 * s.z * w, n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
      for (let i = 0; i < n; i++) { const a = -k * (s.x - s.to) - c * s.v; s.v += a * h; s.x += s.v * h; }
      paint(s.x);
      if (Math.abs(s.x - s.to) < 0.5 && Math.abs(s.v) < 20) { s.x = s.to; s.v = 0; s.run = false; paint(s.x); const d = s.done; s.done = null; if (d) d(); return; }
      requestAnimationFrame(tick);
    };
    s.set = (x) => { s.run = false; s.x = x; s.v = 0; paint(x); };
    s.stop = () => { s.run = false; };
    s.go = (to, o = {}) => { s.to = to; s.z = o.z ?? 1; s.r = o.r ?? 0.35; if (o.v !== undefined) s.v = o.v; s.done = o.done || null; if (!s.run) { s.run = true; s.t = performance.now(); requestAnimationFrame(tick); } };
    return s;
  },
  /* resistance past an edge: the further you pull, the less it follows */
  band(d, dim) { return (1 - 1 / ((d * 0.55) / dim + 1)) * dim; },
  /* where a flick would come to rest (pixels), from its speed in px/s */
  project(v, rate = 0.99) { return ((v / 1000) * rate) / (1 - rate); },
  /* ── One popup lifecycle for every window: the card's sheets, the Control Center's windows and the application's own
     dialogs. `layer` is the backdrop, o.box() the window on it. The window springs open, follows the finger 1:1 when it is
     dragged by its top, resists past the top, and on release projects the flick: it springs back or closes carrying the
     finger's speed. Every close runs the same spring and can be taken over mid-animation. The spring writes --dy (position)
     and --scrim (backdrop strength) on the layer; POPUP_CSS below turns them into pixels. The host keeps its own state:
       enter({ swap })  the window has been shown; swap = it replaced another one, so the backdrop stays fully on
       leave(done)      the window goes; done() runs when it has left (at once with reduced motion)
       reset()          stop everything at the open position
     o: { box(), open(), dismiss(how), phone: media query of the bottom-sheet layout, grip: selector that starts a drag,
          zone: pixels from the top that also do, close: selector of the close button, skip: selector that never drags }.
     dismiss(how) gets "close" for a tap on the close button that drifted and "swipe" for a flick; returning false keeps it. */
  drawer(layer, o) {
    const mm = (q) => !!(window.matchMedia && window.matchMedia(q).matches);
    const phone = () => !!o.phone && mm(o.phone), still = () => mm("(prefers-reduced-motion: reduce)");
    let swap = false, timer = 0, st = null, dragged = false;
    const travel = () => (swap ? 24 : phone() ? o.box()?.getBoundingClientRect().height || 1 : 40); /* desktop: a short rise with a fade */
    const paint = (y) => {
      layer.style.setProperty("--dy", `${y}px`);
      layer.style.setProperty("--scrim", String(swap ? 1 : Math.max(0, Math.min(1, 1 - y / travel()))));
      layer.toggleAttribute("data-moving", y !== 0);
    };
    const sp = UI.spring(paint, () => layer.isConnected);
    /* The on-screen keyboard. A phone shrinks the visual viewport and may scroll the layout viewport under a fixed layer, so a
       window sized in dvh ends up behind the keyboard, or its header scrolls away. While a text field of this window has focus the
       layer is pinned to the visual viewport (--kb-top, --kb-h, data-kb in POPUP_CSS) and a field that is not fully visible is
       scrolled into view inside the window. The visualViewport listeners exist only between focus and blur; no scroll position is
       touched otherwise, so a nested editor closing leaves the parent where it was. */
    let vv = null, kbField = null, kbOff = null, kbRaf = 0, kbGone = 0;
    const isText = (n) => n instanceof Element && n.matches("textarea,[contenteditable=''],[contenteditable=true],input:not([type=checkbox],[type=radio],[type=range],[type=button],[type=submit],[type=reset],[type=file],[type=color],[type=image],[type=hidden])");
    const inLayer = (n) => { for (; n; n = n.parentNode || n.host) if (n === layer) return true; return false; };
    const deepActive = () => { let a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement; return a; };
    const kbStop = () => {
      clearTimeout(kbGone); kbGone = 0; cancelAnimationFrame(kbRaf); kbRaf = 0; kbField = null;
      if (kbOff) { kbOff(); kbOff = null; vv = null; }
      layer.removeAttribute("data-kb"); layer.style.removeProperty("--kb-top"); layer.style.removeProperty("--kb-h");
    };
    const kbApply = () => {
      kbRaf = 0; if (!kbField || !kbField.isConnected || !vv) return;
      const top = Math.round(vv.offsetTop), height = Math.round(vv.height), shown = innerHeight - height - top > 100; /* a keyboard, not a toolbar */
      if (!shown) { layer.removeAttribute("data-kb"); layer.style.removeProperty("--kb-top"); layer.style.removeProperty("--kb-h"); return; }
      layer.style.setProperty("--kb-top", top + "px"); layer.style.setProperty("--kb-h", height + "px"); layer.setAttribute("data-kb", "");
      const box = kbField.closest("label") || kbField, r = box.getBoundingClientRect();
      if (r.top < top + 56 || r.bottom > top + height - 8) box.scrollIntoView({ block: "center", behavior: "auto" }); /* 56: the window's header stays below the edge */
    };
    const kbQueue = () => { if (!kbRaf) kbRaf = requestAnimationFrame(kbApply); };
    layer.addEventListener("focusin", (e) => {
      const t = e.composedPath()[0]; if (!isText(t) || !(vv = kbOff ? vv : window.visualViewport)) return; /* feature detection: no visualViewport, no keyboard handling */
      clearTimeout(kbGone); kbGone = 0; kbField = t;
      if (!kbOff) { vv.addEventListener("resize", kbQueue); vv.addEventListener("scroll", kbQueue); kbOff = () => { vv.removeEventListener("resize", kbQueue); vv.removeEventListener("scroll", kbQueue); }; }
      kbQueue();
    });
    layer.addEventListener("focusout", () => {
      clearTimeout(kbGone); /* focus moving to the next field passes through "no field" for a moment */
      kbGone = setTimeout(() => { kbGone = 0; const a = deepActive(); if (a && isText(a) && inLayer(a)) { kbField = a; kbQueue(); } else kbStop(); }, 120);
    });
    const reset = () => { clearTimeout(timer); timer = 0; st = null; swap = false; sp.done = null; sp.set(0); kbStop(); };
    const api = {
      still, reset,
      enter(opt = {}) {
        clearTimeout(timer); timer = 0; st = null; sp.done = null;
        if (still()) return reset();
        swap = !!opt.swap;
        if (swap || !sp.run) sp.set(travel()); /* from below the screen, or from wherever a leaving window is right now */
        sp.go(0, { z: 1, r: 0.38, done: () => { swap = false; } });
      },
      leave(done) {
        st = null; swap = false;
        const finish = () => { clearTimeout(timer); timer = 0; sp.done = null; kbStop(); if (done) done(); sp.set(0); };
        if (still() || !layer.isConnected) return finish();
        sp.go(travel(), { z: 1, r: 0.3, done: finish });
        clearTimeout(timer); timer = setTimeout(finish, 900); /* a hidden tab pauses animation frames */
      },
    };
    if (!o.dismiss) return api;
    const inBox = (e) => { const b = o.box(); return b && b.contains(e.target) ? b : null; };
    layer.addEventListener("pointerdown", (e) => {
      const box = inBox(e);
      if (!box || e.button > 0 || !phone() || !o.open() || e.target.closest("input,select,textarea,a,[role=slider]") || (o.skip && e.target.closest(o.skip))) return;
      if (e.clientY - box.getBoundingClientRect().top > (o.zone || 0) && !e.target.closest(o.grip)) return;
      st = { box, x: e.clientX, y: e.clientY, id: e.pointerId, from: sp.x, lock: false, btn: !!e.target.closest(o.close), x0: e.clientX, y0: e.clientY, s: [[e.clientY, performance.now()]] };
    });
    layer.addEventListener("pointermove", (e) => {
      if (!st || e.pointerId !== st.id) return;
      st.ly = e.clientY; st.lx = e.clientX;
      if (!st.lock) { /* a horizontal drag (tab bar) stays with the content */
        const dx = e.clientX - st.x, dy = e.clientY - st.y;
        if (Math.hypot(dx, dy) < 8) return;
        if (Math.abs(dy) <= Math.abs(dx)) { st = null; return; }
        st.lock = true; dragged = true; swap = false; sp.stop(); st.from = sp.x; st.y = e.clientY; try { st.box.setPointerCapture(e.pointerId); } catch (_) {}
      }
      const now = performance.now(); st.s.push([e.clientY, now]); while (st.s.length > 5 || (st.s.length > 1 && now - st.s[0][1] > 100)) st.s.shift();
      const y = st.from + e.clientY - st.y;
      sp.x = y < 0 ? -UI.band(-y, 80) : y; sp.v = 0; paint(sp.x);
    });
    const end = (cancel) => {
      if (!st) return; const s = st; st = null; if (!s.lock) return;
      /* a tap on × that drifted a few px is still a tap: pointer capture would redirect its click to the window and the drag guard would swallow it, so close here */
      if (s.btn && Math.hypot((s.lx ?? s.x0) - s.x0, (s.ly ?? s.y0) - s.y0) < 24) { dragged = false; sp.go(0, { z: 1, r: 0.3 }); if (o.open()) o.dismiss("close"); return; }
      setTimeout(() => { dragged = false; }, 0); /* only the click that ends this drag is swallowed */
      const a = s.s[0], b = s.s[s.s.length - 1], v = b && a && b[1] > a[1] ? ((b[0] - a[0]) / (b[1] - a[1])) * 1000 : 0;
      if (!cancel && (sp.x + UI.project(v) > travel() * 0.5 || v > 900)) { sp.v = v; if (o.dismiss("swipe") !== false) return; } /* the close spring takes over the speed */
      sp.go(0, { z: v > 300 || sp.x < 0 ? 0.8 : 1, r: 0.3, v: sp.v || v }); /* a little bounce only after a flick */
    };
    layer.addEventListener("pointerup", () => end(false)); layer.addEventListener("pointercancel", () => end(true));
    layer.addEventListener("pointerdown", () => { dragged = false; }, true);
    layer.addEventListener("click", (e) => { if (dragged) { dragged = false; e.stopPropagation(); e.preventDefault(); } }, true); /* a drag that began on × does not also press it */
    layer.addEventListener("dragstart", (e) => { if (e.target.closest?.(o.grip)) e.preventDefault(); }); /* a native text drag would cancel the gesture */
    return api;
  },
  /* what a button just opened comes into view: only as far as needed, from its top when it is taller than the window */
  reveal(node) {
    const calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    node?.scrollIntoView?.({ block: "nearest", behavior: calm ? "auto" : "smooth" });
  },
  /* a redraw keeps the place: remembers every scrolled box around the node, and the returned function puts them back */
  holdScroll(node) {
    const boxes = [];
    for (let n = node; n; n = n.parentElement || n.getRootNode?.().host) if (n.scrollTop) boxes.push([n, n.scrollTop]);
    return () => { for (const [n, top] of boxes) if (n.scrollTop !== top) n.scrollTop = top; };
  },
  /* Live values, the one way for the whole card: writes markup into a box that is already on screen and touches only what differs.
     It compares with what the box really holds, never with a remembered text, so a value cannot stay old. What did not change
     stays the same element: a press, the focus and a running animation survive a new reading. data-own marks an element
     whose content belongs to another part of the card. */
  patch(box, html) {
    const tpl = document.createElement("template"); tpl.innerHTML = html;
    const kids = (o, n) => {
      const was = [...o.childNodes], now = [...n.childNodes];
      now.forEach((x, i) => { const w = was[i]; if (!w) o.append(x); else if (w.nodeName !== x.nodeName) w.replaceWith(x); else node(w, x); });
      was.slice(now.length).forEach((x) => x.remove());
    };
    const node = (o, n) => {
      if (o.nodeType !== 1) { if (o.data !== n.data) o.data = n.data; return; }
      for (const a of [...o.attributes]) if (!n.hasAttribute(a.name)) o.removeAttribute(a.name);
      for (const a of n.attributes) if (o.getAttribute(a.name) !== a.value) o.setAttribute(a.name, a.value);
      if (!n.hasAttribute("data-own")) kids(o, n);
    };
    kids(box, tpl.content);
  },
  /* A part that changes its height, or leaves, moves smoothly, so what is under it never jumps. change() makes the change; without it
     the part closes together with the gap above it and is then removed. A new call, or UI.glideStop, ends the one that runs. */
  glide(node, change) {
    UI.glideStop(node);
    const calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches, from = node.offsetHeight, st = getComputedStyle(node);
    const first = { height: from + "px", marginTop: st.marginTop, paddingTop: st.paddingTop, paddingBottom: st.paddingBottom, borderTopWidth: st.borderTopWidth, borderBottomWidth: st.borderBottomWidth, opacity: 1 };
    if (change) change();
    const to = change ? node.offsetHeight : 0;
    if (calm || !from || from === to || typeof node.animate !== "function") { if (!change) node.remove(); return; }
    const gap = parseFloat(getComputedStyle(node.parentElement).rowGap) || 0, fixed = { boxSizing: "border-box", minHeight: 0, overflow: "hidden" };
    const frames = change ? [{ ...fixed, height: from + "px" }, { ...fixed, height: to + "px" }]
      : [{ ...fixed, ...first }, { ...fixed, height: 0, marginTop: -gap + "px", paddingTop: 0, paddingBottom: 0, borderTopWidth: 0, borderBottomWidth: 0, opacity: 0 }];
    const run = node._glide = node.animate(frames, { duration: 280, easing: "cubic-bezier(.4,0,.2,1)", fill: change ? "none" : "forwards" });
    run.onfinish = () => { if (node._glide !== run) return; node._glide = null; if (!change) node.remove(); };
  },
  /* While a box is written again it is empty for a moment. Safari may lay the page out right then: the page gets shorter, and a reader who
     stands at its bottom is thrown up. The box keeps its height until the returned function is called. */
  holdHeight(node) {
    const h = node.isConnected ? node.getBoundingClientRect().height : 0; if (!h) return () => {};
    node._holds = (node._holds || 0) + 1; node.style.minHeight = Math.ceil(h) + "px";
    let done = false; return () => { if (done) return; done = true; if (!--node._holds) node.style.minHeight = ""; };
  },
  glideStop(node) { const run = node && node._glide; if (run) { node._glide = null; run.cancel(); } },
  /* while a window is open, dragging does not "pass through" to the HA page behind it: only what scrolls inside the window scrolls, and at its ends it does not pass further */
  noChain(sheet) {
    let y0 = 0, x0 = 0, axis = null;
    /* a wheel on the backdrop must not scroll the dashboard behind it (a modal dialog does not stop scrolling by itself) */
    sheet.addEventListener("wheel", (e) => {
      for (const n of e.composedPath()) {
        if (n === sheet) break;
        if (!(n instanceof Element)) continue;
        const oy = getComputedStyle(n).overflowY;
        if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight + 1) return; /* this part scrolls itself */
      }
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    sheet.addEventListener("touchstart", (e) => { y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; axis = null; }, { passive: true });
    sheet.addEventListener("touchmove", (e) => {
      if (!e.cancelable) return;
      const dy = e.touches[0].clientY - y0, dx = e.touches[0].clientX - x0;
      /* the direction locks once, after the first ~8px; small accidental movements at the start do not cut the horizontal drag (tab bar) */
      if (!axis) { if (Math.hypot(dx, dy) < 8) return; axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y"; }
      const horiz = axis === "x";
      if (e.composedPath().some((n) => n instanceof Element && n.matches("input[type=range]"))) return; /* dragging a slider must reach the slider */
      for (const n of e.composedPath()) {
        if (n === sheet) break;
        if (!(n instanceof Element)) continue; /* the Settings shadowRoot: we continue to the host, which is what scrolls */
        if (horiz) { const ox = getComputedStyle(n).overflowX; if ((ox === "auto" || ox === "scroll") && n.scrollWidth > n.clientWidth + 1) return; } /* horizontal scroll (temperature selector) */
        const oy = getComputedStyle(n).overflowY;
        if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight + 1) {
          const top = n.scrollTop <= 0, bot = n.scrollTop + n.clientHeight >= n.scrollHeight - 1;
          if (!((top && dy > 0) || (bot && dy < 0))) return;
          break;
        }
      }
      e.preventDefault();
    }, { passive: false });
  },
  /* an outside tap on a native dialog: only a gesture that starts and ends outside it counts */
  outsideClose(dialog, close) {
    let down = false;
    const out = (e) => { if (e.target !== dialog) return false; const r = dialog.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
    dialog.addEventListener("pointerdown", (e) => { down = out(e); });
    dialog.addEventListener("click", (e) => { if (down && out(e)) close(); down = false; });
  },
  /* Opens one of the application's own native dialogs with the shared entrance and backdrop. Native Home Assistant dialogs
     keep their own lifecycle and never come here. Returns leave(done), the shared exit. */
  modal(dialog, close) {
    const d = UI.drawer(dialog, { box: () => dialog });
    dialog.classList.add("cp-modal");
    if (!dialog.querySelector(":scope > style[data-popup]")) { const s = document.createElement("style"); s.dataset.popup = "1"; s.textContent = POPUP_CSS; dialog.prepend(s); }
    dialog.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
    UI.outsideClose(dialog, close);
    dialog.showModal(); d.enter();
    return (done) => d.leave(done);
  },
  /* The one yes/no question outside the card's command sheet: an alert dialog that starts on the safe answer. Cancel,
     Escape and a tap outside answer no; only the named button answers yes. Resolves after the dialog has left. */
  confirmDialog(host, title, text, label, config) {
    return new Promise((resolve) => {
      const d = document.createElement("dialog"), id = "cpq" + (UI._cq = (UI._cq || 0) + 1);
      d.className = "companion-confirm"; d.setAttribute("role", "alertdialog"); d.setAttribute("aria-labelledby", id); d.setAttribute("aria-describedby", id + "t");
      if (config) window.__DEEPAL_COMPANION_UI.applyPalette(d, config);
      d.innerHTML = `<h2 id="${id}"></h2><p id="${id}t"></p><div class="row"><button type="button" data-no></button><button type="button" class="primary" data-yes></button></div>`;
      d.querySelector("h2").textContent = title; d.querySelector("p").textContent = text;
      const no = d.querySelector("[data-no]"), yes = d.querySelector("[data-yes]"); no.textContent = T("Cancel"); yes.textContent = label;
      let answered = false, leave = null;
      const done = (value) => { if (answered) return; answered = true; const end = () => { d.remove(); resolve(value); }; if (leave) leave(end); else end(); };
      no.onclick = () => done(false); yes.onclick = () => done(true);
      host.append(d); leave = UI.modal(d, () => done(false)); no.focus({ preventScroll: true });
    });
  },
  /* toggles across a rebuild: a picked tile or switch that changed is drawn in its old state first, so its
     tick and knob animate to the new state on the new element instead of appearing at once */
  flipKey(n) { return [...n.attributes].filter((x) => x.name.startsWith("data-")).map((x) => x.name + "=" + x.value).join("&"); },
  flipSnap(root) { const m = new Map(); root.querySelectorAll("button[aria-pressed]").forEach((n) => { const k = UI.flipKey(n); if (k) m.set(k, n.getAttribute("aria-pressed")); }); return m; },
  /* call flipPrime right after the rebuild, before anything measures the layout, and flipRun at the end */
  flipPrime(root, snap) {
    if (!snap || !snap.size) return null;
    const changed = [];
    root.querySelectorAll("button[aria-pressed]").forEach((n) => { const k = UI.flipKey(n), was = snap.get(k), now = n.getAttribute("aria-pressed"); if (k && was !== undefined && was !== now) changed.push([n, was, now]); });
    changed.forEach(([n, was]) => UI.flipPaint(n, was));
    return changed.length ? changed : null;
  },
  flipRun(changed) {
    if (!changed) return;
    changed.forEach(([n]) => [n, ...n.querySelectorAll("*")].forEach((e) => { void getComputedStyle(e).transform; void getComputedStyle(e, "::after").transform; }));
    changed.forEach(([n, , now]) => UI.flipPaint(n, now));
  },
  flipPaint(n, v) { const on = v === "true"; n.setAttribute("aria-pressed", v); n.classList.toggle("on", on); n.querySelector(":scope > .sw")?.classList.toggle("on", on); },


  /* dragging a horizontal list with the mouse (touch uses native scroll). h.start/h.end are called only if a real drag happened;
     the click that follows the drag is swallowed. */
  drag(el, h = {}) {
    let d = null, swallow = false;
    el.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse" && e.button === 0) { d = { x: e.clientX, l: el.scrollLeft, m: false }; swallow = false; } });
    el.addEventListener("pointermove", (e) => {
      if (!d) return;
      if (!d.m && Math.abs(e.clientX - d.x) > (h.th || 5)) { d.m = true; if (h.start) h.start(e); }
      if (d.m) el.scrollLeft = d.l - (e.clientX - d.x);
    });
    const end = () => { if (!d) return; const m = d.m; d = null; if (m) { swallow = true; setTimeout(() => { swallow = false; }, 50); if (h.end) h.end(); } };
    ["pointerup", "pointercancel", "lostpointercapture", "pointerleave"].forEach((ev) => el.addEventListener(ev, end));
    el.addEventListener("click", (e) => { if (swallow) { e.stopImmediatePropagation(); e.preventDefault(); swallow = false; } }, true);
  },

};

/* The look of the shared popup lifecycle (UI.drawer): one backdrop, one movement, one drag handle, one question dialog.
   Used by the card's own styles, by the Control Center's and, through UI.modal, inside each native dialog.
   Every window starts beside an open Home Assistant sidebar: --ha-sidebar-width (--mdc-drawer-width before 2026.6) is its
   width, and it is unset where the sidebar lies over the page (phone). */
const POPUP_CSS = `
.sheet,.cc-veil{background:color-mix(in srgb,var(--cp-scrim) calc(var(--scrim,1) * 100%),transparent);backdrop-filter:blur(calc(var(--scrim,1) * 12px));-webkit-backdrop-filter:blur(calc(var(--scrim,1) * 12px));overscroll-behavior:contain}
.cc-veil[data-moving]>.cc-sheet,dialog.cp-modal[data-moving]{transform:translate3d(0,var(--dy,0px),0);will-change:transform}
dialog.cp-modal{opacity:var(--scrim,1);inset-inline-start:var(--ha-sidebar-width,var(--mdc-drawer-width,0px))}
dialog.cp-modal::backdrop{background:color-mix(in srgb,var(--cp-scrim,rgba(0,0,0,.6)) calc(var(--scrim,1) * 100%),transparent);backdrop-filter:blur(calc(var(--scrim,1) * 12px));-webkit-backdrop-filter:blur(calc(var(--scrim,1) * 12px))}
@media (min-width:701px){.cc-veil>.cc-sheet{opacity:var(--scrim,1)}}
.sheet[data-kb],.cc-veil[data-kb]{inset:auto;top:var(--kb-top,0px);inset-inline:var(--ha-sidebar-width,var(--mdc-drawer-width,0px)) 0;height:var(--kb-h,100%)}
.sheet[data-kb]>.box,.cc-veil[data-kb]>.cc-sheet{max-height:100%;min-height:0}
.cc-veil[data-kb]>.cc-sheet[data-size=full]{height:100%}
dialog.cp-modal[data-kb]{max-height:calc(var(--kb-h,100dvh) - 24px);margin-block:calc(var(--kb-top,0px) + 12px) auto}
@media (max-width:700px){.cc-sheet>.sh{position:relative;touch-action:none;-webkit-user-select:none;user-select:none}.cc-sheet>.sh::before{content:"";position:absolute;left:50%;top:calc(var(--sh-top,0px) + 4px);width:38px;height:4px;margin-left:-19px;border-radius:3px;background:var(--cp-off-line,var(--divider-color))}}
.companion-confirm{box-sizing:border-box;width:min(420px,calc(100vw - 24px));margin:auto;padding:18px;border:1px solid var(--cp-off-line,var(--divider-color));border-radius:20px;color:var(--ds-fg,var(--primary-text-color));background:var(--ds-card,var(--card-background-color));font-family:inherit}
.companion-confirm h2{margin:0 0 8px;font-size:16px;font-weight:600;font-family:inherit}
.companion-confirm p{margin:0 0 16px;font-size:13px;line-height:1.5;color:var(--ds-fg2,var(--secondary-text-color))}
.companion-confirm .row{display:flex;justify-content:flex-end;gap:10px}
.companion-confirm button{min-height:44px;padding:0 18px;border:1px solid var(--cp-off-line,var(--divider-color));border-radius:12px;background:transparent;color:inherit;font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.companion-confirm button:focus-visible{outline:2px solid var(--cp-accent,var(--primary-color));outline-offset:2px}
.companion-confirm button.primary{background:rgba(var(--ds-bad,248,113,113),.18);border-color:rgba(var(--ds-bad,248,113,113),.55)}
`;
/* The controls that the workspaces had each drawn for themselves: one button (neutral, primary, danger) and one tab or mode
   switch, with one size, radius, focus ring, selected and disabled state. .btn1/.btn2 are the Control Center's, .mt the
   Maintenance workspace's, .enpanel the Energy and Costs window's. Switches and the settings' .seg are companion-shared.css. */
const CONTROLS_CSS = `
.btn1,.btn2,.mt .btn,.enpanel .cc-button{display:inline-flex;align-items:center;justify-content:center;gap:8px;box-sizing:border-box;min-height:44px;padding:8px 16px;border:1px solid var(--cp-off-line,var(--divider-color));border-radius:var(--cp-ctl-r,12px);background:var(--cp-off-bg);color:var(--ds-fg,var(--primary-text-color));font:inherit;font-size:13.5px;font-weight:650;line-height:1.25;cursor:pointer}
.btn1,.mt .btn.primary,.enpanel .cc-button.primary{border-color:transparent;background:var(--cp-accent);color:var(--cp-ink)}
.btn2.danger,.mt .btn.danger,.enpanel .cc-button.danger{border-color:rgba(var(--ds-bad),.35);color:color-mix(in srgb,rgb(var(--ds-bad)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
:is(.btn1,.btn2,.mt .btn,.enpanel .cc-button):disabled{opacity:.45;cursor:default}
:is(.btn1,.btn2,.mt .btn,.enpanel .cc-button):focus-visible{outline:2px solid var(--cp-accent);outline-offset:2px}
:is(.btn1,.btn2,.mt .btn,.enpanel .cc-button) :is(.i,ha-icon){--is:18px;--mdc-icon-size:18px}
.mt .tabs,.enpanel .en-cost-tabs{display:flex;gap:4px;box-sizing:border-box;padding:3px;border:1px solid var(--cp-off-line,var(--divider-color));border-radius:var(--cp-ctl-r,12px);background:var(--cp-off-bg)}
:is(.mt .tabs,.enpanel .en-cost-tabs)>button{display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:1 1 0;min-width:0;min-height:38px;padding:4px 12px;border:0;border-radius:calc(var(--cp-ctl-r,12px) - 3px);background:transparent;color:var(--ds-fg2,var(--secondary-text-color));font:inherit;font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer}
:is(.mt .tabs,.enpanel .en-cost-tabs)>button{position:relative}:is(.mt .tabs,.enpanel .en-cost-tabs)>button::before{content:"";position:absolute;inset:-3px -2px}
:is(.mt .tabs,.enpanel .en-cost-tabs)>button:focus-visible{outline:2px solid var(--cp-accent);outline-offset:-2px}
`;
/* Shared header for all sheets (Settings, Notifications, Diagnostics, Energy): icon + title + close */
const sheetHd = (icon, title, sub = "") => `<div class="hd sh"><span class="eic">${ico(icon)}</span><div class="ttl"><h3>${esc(KIT.soft(title))}</h3>${sub ? `<small class="ver">${esc(sub)}</small>` : ""}</div><button class="x" data-close aria-label="Close">${ico("close")}</button></div>`;
