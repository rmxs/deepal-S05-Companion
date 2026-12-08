/* ───── Shared UI tools (card + settings) — whatever is used in 2+ places lives here ───── */
const UI = {
  /* Local clock time HH:MM. */
  clock(d) { return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); },
  /* Remaining charge time as "H:MM". The car's text sensor already says "22:53"; some setups give plain minutes ("1373"), which are turned into hours and minutes here. Anything else is returned unchanged. */
  leftHm(raw) {
    const t = String(raw ?? "").trim();
    if (/^\d+:\d{1,2}/.test(t)) return t;
    if (/^\d+(\.\d+)?$/.test(t)) { const m = Math.round(Number(t)); return Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0"); }
    return raw ?? "";
  },
  /* Charging target (advisory). Returns the goal, whether it is already reached and, while charging, an estimated time to reach it. The estimate assumes the car's remaining time runs to 100 % at a steady rate; charging slows near the top, so it is never a promise. Null when no goal is set. */
  chargeTarget(battery, charging, remaining, target, now = Date.now()) {
    const goal = Number(target), pct = Number(battery), m = /^(\d+):(\d{1,2})/.exec(String(UI.leftHm(remaining) || ""));
    if (!Number.isFinite(goal) || goal < 50 || goal > 100 || battery === null || battery === undefined || !Number.isFinite(pct)) return null;
    const level = Math.min(100, Math.max(0, pct)), reached = level >= goal;
    let eta = null;
    if (charging && !reached && level < 100 && m) {
      const minutes = (Number(m[1]) * 60 + Number(m[2])) * (goal - level) / (100 - level);
      if (minutes > 0) eta = new Date(now + minutes * 60000);
    }
    return { goal, reached, eta };
  },
  /* "#rrggbb" → "r,g,b" (or the default d) */
  hex2rgb(h, d) { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || "").trim()); return m ? [0, 2, 4].map((i) => parseInt(m[1].substr(i, 2), 16)).join(",") : d; },

  /* Sliding "pill" behind the active button (tabs, .seg choices). The container gets the class .hp.
     prev = {x,w} from the previous render (the settings are rebuilt entirely) → the pill starts from there and slides. */
  pill(box, prev, now) {
    /* if the container or button size changes (appearance, translation, font) we measure again without animation */
    if (!box._ro && typeof ResizeObserver === "function") box._ro = new ResizeObserver(() => { const a = box.querySelector(":scope > button.on"); if (!box._pg || !a || box._pg !== `${a.offsetLeft}/${a.offsetWidth}`) UI.pill(box, null, true); });
    if (box._ro) { box._ro.observe(box); box.querySelectorAll(":scope > button").forEach((b) => box._ro.observe(b)); }
    const ab = box.querySelector(":scope > button.on");
    if (!ab || !ab.offsetWidth) { box._pg = ""; return; }
    box.classList.add("hp");
    let p = box.querySelector(":scope > .vpill");
    const fresh = !p;
    if (fresh) { p = document.createElement("i"); p.className = "vpill"; box.appendChild(p); }
    const set = (x, w) => { p.style.width = `${w}px`; p.style.transform = `translateX(${x}px)`; };
    if (fresh || now) {
      p.style.transition = "none";
      set(fresh && prev ? prev.x : ab.offsetLeft, fresh && prev ? prev.w : ab.offsetWidth);
      void p.offsetWidth; p.style.transition = "";
    }
    set(ab.offsetLeft, ab.offsetWidth); box._pg = `${ab.offsetLeft}/${ab.offsetWidth}`;
  },
  pillKey(box) { return box.classList.contains("tabs") ? "tabs" : (d => d.sset?.split("|")[0] || d.k || "")((box.querySelector(":scope > button") || {}).dataset || {}); },
  /* before a root is rebuilt: the pills' positions; after render: pillApply */
  pillSnap(root) {
    const m = new Map();
    root.querySelectorAll(".seg.hp,.tabs.hp").forEach((b) => { const a = b.querySelector(":scope > button.on"), k = UI.pillKey(b); if (a && k) m.set(k, { x: a.offsetLeft, w: a.offsetWidth }); });
    return m;
  },
  pillApply(root, snap) { root.querySelectorAll(".seg,.tabs").forEach((b) => UI.pill(b, snap && snap.get(UI.pillKey(b)))); },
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

/* Shared header for all sheets (Settings, Notifications, Diagnostics, Energy): icon + title + close */
const sheetHd = (icon, title, sub = "") => `<div class="hd sh"><span class="eic">${ico(icon)}</span><div class="ttl"><h3>${esc(title)}</h3>${sub ? `<small class="ver">${esc(sub)}</small>` : ""}</div><button class="x" data-close aria-label="Close">${ico("close")}</button></div>`;
