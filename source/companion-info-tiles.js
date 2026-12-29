/* Information Tiles component: the tile markup of the Info section (built-in items from INFO_ITEMS in the configured order and
   visibility, then the custom items) and its write into the section. Stateless: the card passes the configuration and these
   lookups (deps): hasFuel(), chargerLimitTile(), plan() -> {on, text} | null, numeric(id) -> {v, stale}, str(id), fmtNum(n, d),
   unit(id), entityId(id), entity(id), U: the car's units (haUnits). Taps and keys on the tiles (data-ent, data-plan, data-tap, data-hold) stay with the card's
   shared handlers; INFO_ITEMS stays in card.js because Statistics and the settings use it too. */
/* The strip is one surface with a persistent scrolling track (#itrack). Each tile is a framed icon, then the value (the unit smaller)
   over its label. Values are worded exactly as before; only their markup is split into number and unit. */
/* text is the shown value, unit its unit when the caller has it separately; a value with no digit, or a long one, uses the smaller text size */
function infoValue(text, unit, extra = "") {
  const t = unit ? `${text} ${unit}` : String(text);
  return `<div class="v"${/\d/.test(t) && t.length <= 11 ? "" : " data-txt"}${text === "--" ? " data-na" : ""}>${esc(text)}${unit ? ` <span class="u">${esc(unit)}</span>` : ""}${extra}</div>`;
}
/* a value that already carries its unit in a translated template ("16,605 km"): split it only when it is a number and a short unit */
function infoSplit(v) { const m = /^(-?\d[\d.,'\u00a0\u202f]*)\s+(\S{1,5})$/.exec(String(v)); return m ? [m[1], m[2]] : [String(v), ""]; }
function infoTilesMarkup(c, deps) {
  const tiles = [], U = deps.U || haUnits(null);
  for (const id of c.info_order.filter(id=>(c.info||[]).includes(id))) {
    const it = INFO_ITEMS[id]; if (!it) continue;
    if (id === "charger_limit") { const ct = deps.chargerLimitTile(); if (ct) tiles.push(ct); continue; }
    if (id === "next_service") { const mt = maintenanceTile(deps.maintenance(), deps); if (mt) tiles.push(mt); continue; }
    if ((id === "fuel_level" || id === "fuel_volume") && !deps.hasFuel()) continue;
    if (id === "charge_plan") {
      const plan = deps.plan(); if (!plan) continue;
      tiles.push(`<div class="tile" data-plan role="button" tabindex="0">${ico("plan")}<div>${infoValue(plan.text)}<div class="l" title="${esc(T("Charge plan"))}"><span>${esc(T("Charge plan"))}</span></div></div>${plan.on ? '<i class="cpd"></i>' : ""}</div>`);
      continue;
    }
    const { v: n } = it[3] === null ? { v: null } : deps.numeric(it[0]);
    const s = deps.str(it[0]);
    if (s === null && n === null) continue;
    const value = it[3] === null ? infoValue(s === null ? "--" : stateText(s)) : n === null ? infoValue("--") : infoValue(deps.fmtNum(n, it[3]), String(deps.unit(it[0]) || "").trim());
    tiles.push(`<div class="tile" data-ent="${esc(deps.entityId(it[0]))}" role="button" tabindex="0">${ico(it[2])}<div>${value}<div class="l" title="${esc(U.t(it[1]))}"><span>${esc(U.t(it[1]))}</span></div></div></div>`);
  }
  for (const x of c.info_custom || []) {
    const o = deps.entity(x.entity), n = o ? parseFloat(o.state) : NaN;
    const label = x.label || o?.attributes?.friendly_name || x.entity;
    const value = !o || BAD.includes(o.state) ? infoValue("--") : Number.isFinite(n) ? infoValue(deps.fmtNum(n, 1), String(o.attributes?.unit_of_measurement || x.unit || "").trim()) : infoValue(stateText(o.state));
    tiles.push(`<div class="tile" data-ent="${esc(x.entity)}" role="button" tabindex="0"${x.tap_action ? ` data-tap="${esc(JSON.stringify(x.tap_action))}"` : ""}${x.hold_action ? ` data-hold="${esc(JSON.stringify(x.hold_action))}"` : ""}>${ico(x.icon || "info")}<div>${value}<div class="l" title="${esc(label)}"><span>${esc(label)}</span></div></div></div>`);
  }
  return tiles;
}
/* The section is hidden when it has no tiles or the user hid it. The track keeps its scroll position: it is written only when the markup changed. */
function infoTilesPaint(host, tiles, hidden) {
  const track = host.querySelector(".itrack"), html = tiles.join("");
  if (track && track._h !== html) {
    const prev = track._t; track._h = html; track._t = tiles;
    if (!(prev && prev.length === tiles.length && track.children.length === tiles.length && infoTilesPatch(host, track, prev, tiles))) { infoMarqueeReset(host); track.innerHTML = html; host._mqDirty = true; }
  }
  host.toggleAttribute("data-off", !tiles.length || hidden);
}
/* A live update (same items, new values) changes only what differs: the tile's attributes, icon and value stay in the existing tile and its
   label node is left alone, so a running label marquee, a focused tile and the scroll position are not disturbed. A tile whose label changed is
   replaced (its marquee is measured again). Returns false when the shape differs, so the caller rewrites the whole track. */
function infoTilesPatch(host, track, prev, tiles) {
  const tpl = document.createElement("template");
  for (let i = 0; i < tiles.length; i++) {
    if (prev[i] === tiles[i]) continue;
    tpl.innerHTML = tiles[i]; const n = tpl.content.firstElementChild, o = track.children[i], nl = n && n.querySelector(".l"), ol = o && o.querySelector(".l");
    if (!n || !o || !nl || !ol || nl.title !== ol.title || nl.textContent !== ol.textContent || n.className !== o.className) {
      if (!n || !o) return false;
      o.replaceWith(n); host._mqDirty = true; continue;
    }
    for (const a of [...o.attributes]) if (!n.hasAttribute(a.name)) o.removeAttribute(a.name);
    for (const a of n.attributes) if (o.getAttribute(a.name) !== a.value) o.setAttribute(a.name, a.value);
    const ob = o.querySelector(":scope > div"), nb = n.querySelector(":scope > div"), ov = ob && ob.querySelector(":scope > .v"), nv = nb && nb.querySelector(":scope > .v");
    if (!ob || !nb || !ov || !nv) { o.replaceWith(n); host._mqDirty = true; continue; }
    if (ov.outerHTML !== nv.outerHTML) { if (ov.textContent.length !== nv.textContent.length) host._mqDirty = true; ov.replaceWith(nv); } /* a longer value may push the last item off the edge */
    const oi = o.querySelector(":scope > svg, :scope > ha-icon, :scope > .ico"), ni = n.querySelector(":scope > svg, :scope > ha-icon, :scope > .ico");
    if (oi && ni && oi.outerHTML !== ni.outerHTML) oi.replaceWith(ni);
    const oc = o.querySelector(":scope > .cpd"), nc = n.querySelector(":scope > .cpd");
    if (!!oc !== !!nc) { if (nc) o.append(nc); else oc.remove(); }
  }
  return true;
}
/* Every item is as wide as its own words (styles/info-tiles.css). When they do not all fit, the strip scrolls: data-l and data-r fade the
   side that has more, and if an item ends exactly at the edge every item gets a few more pixels, so the next one always shows.
   Called after every render and on resize and scroll (the card's _scUpd). The first call binds the listeners of this strip once; the
   card's destroy disconnects the observer. */
/* Where the user left the strip, per car and view, while the page is open. A dashboard may take the card off the page and put it back, or make
   a new one in its place (a return from the background does both), and a new strip starts from its first item. */
const INFO_AT = new Map();
const infoKey = (card) => (card._companion && !card._previewSourceHass ? JSON.stringify([card._companion.vehicle_id, card._companion.view_id]) : "");
function infoNote(host, track, card) {
  if (host._back) return; /* not put back yet: this is the start of a new strip, not a choice */
  const left = track.scrollLeft, max = track.scrollWidth - track.clientWidth; if (!track.clientWidth) return;
  if (host._at && host._at.end && host._at.max !== max) return; /* an item changed its width and the browser moved the strip: not the user */
  host._at = { left, max, end: max > 2 && left >= max - 2 }; const key = infoKey(card); if (key) INFO_AT.set(key, host._at);
}
/* After a return the strip goes back to its place; a strip that stands at its end stays there when an item gets wider. */
function infoPlace(host, track, card) {
  const max = track.scrollWidth - track.clientWidth, spot = host._back || host._at; if (!spot || max <= 2) return;
  const left = host._back ? (spot.end ? max : Math.min(spot.left, max)) : spot.end && spot.max !== max ? max : null;
  host._back = null; if (left === null) return;
  if (Math.abs(track.scrollLeft - left) > 1) track.scrollLeft = left;
  host._at = null; infoNote(host, track, card);
}
function infoTilesLayout(host, card) {
  const track = host && host.querySelector(".itrack"); if (!track) return;
  if (!host._ib) infoTilesBind(host, track, card);
  if (!host._ibw && card.isConnected) infoTilesWatch(host, card);
  const avail = track.clientWidth; if (!track.children.length || !avail) return;
  if (host._mqDirty) { host._mqDirty = false; const at = track.scrollLeft; infoPeek(track, avail); if (track.scrollLeft !== at) track.scrollLeft = at; /* measuring makes the strip narrower for a moment */ infoMarqueeUpdate(host, track); } /* the names are measured at their final width */
  infoPlace(host, track, card);
  const max = track.scrollWidth - avail, more = max > 2;
  track.toggleAttribute("data-scroll", more);
  track.toggleAttribute("data-l", more && track.scrollLeft > 2);
  track.toggleAttribute("data-r", more && track.scrollLeft < max - 2);
}
function infoPeek(track, avail) {
  /* cut means its icon or its words are, not only the empty space after them */
  const x0 = track.children[0].offsetLeft, cut = (extra) => [...track.children].some((t) => { const l = t.offsetLeft - x0; return l < avail - 28 && l + t.offsetWidth - 14 - extra > avail + 6; });
  track.style.setProperty("--e", "0px"); track.removeAttribute("data-tight");
  if (track.scrollWidth > avail + 2) { track.setAttribute("data-tight", ""); if (track.scrollWidth <= avail + 2) return; track.removeAttribute("data-tight"); } /* tighter spacing only when that shows them all */
  for (const extra of [0, 4, 8, 12, 16, 20, 24, 28]) { track.style.setProperty("--e", extra + "px"); if (track.scrollWidth <= avail + 2 || cut(extra)) return; }
  track.style.setProperty("--e", "0px");
}
/* What infoTilesDestroy releases (resize and reduced motion): set up again by the first layout after the card returns to the page. */
function infoTilesWatch(host, card) {
  host._ibw = true; host._back = host._at || INFO_AT.get(infoKey(card)) || null;
  if (typeof ResizeObserver === "function") { host._scRO = new ResizeObserver((list) => { const w = Math.round(list[list.length - 1].contentRect.width); if (w !== host._mqW) { host._mqW = w; host._mqDirty = true; } card._scSoon(); }); host._scRO.observe(host); }
  if (window.matchMedia) { host._mqMedia = matchMedia("(prefers-reduced-motion: reduce)"); host._mqOnMedia = () => { host._mqDirty = true; card._scSoon(); }; host._mqMedia.addEventListener("change", host._mqOnMedia); }
}
function infoTilesBind(host, track, card) {
  host._ib = true;
  /* An item was opened: the strip stays where the user left it. The browser may send it back to the start while the window opens or closes
     (seen on an iPhone); that one jump is undone. Any other movement, or the user's next touch, wheel or key on the strip, ends this. */
  let keep = 0;
  const release = () => { keep = 0; }, hold = () => { keep = track.scrollLeft; };
  track.addEventListener("scroll", () => {
    if (keep > 24) { const at = track.scrollLeft; if (at <= 2) track.scrollLeft = keep; else if (Math.abs(at - keep) > 24) release(); }
    if (host._ibw) infoNote(host, track, card);
    card._scSoon();
  }, { passive: true });
  for (const by of ["pointerdown", "wheel", "keydown"]) track.addEventListener(by, () => { host._back = null; }, { passive: true }); /* the user moves it: nothing to put back */
  track.addEventListener("pointerdown", release); track.addEventListener("wheel", release, { passive: true });
  track.addEventListener("pointerup", () => { if (!drag || !drag.moved) hold(); });
  track.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") hold(); else release(); });
  track.addEventListener("focusin", (e) => { if (e.target.matches(":focus-visible")) release(); });
  const smooth = () => (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
  const to = (left) => track.scrollTo({ left: Math.max(0, Math.min(left, track.scrollWidth - track.clientWidth)), behavior: smooth() });
  /* mouse drag: touch and trackpad scroll natively. A drag never counts as a tap: the click that follows it is swallowed. */
  let drag = null, swallow = false, timer = 0;
  track.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || !track.hasAttribute("data-scroll")) return;
    drag = { x: e.clientX, left: track.scrollLeft, id: e.pointerId, moved: false };
  });
  track.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) > 5) { drag.moved = true; track.dataset.dragging = ""; try { track.setPointerCapture(drag.id); } catch (_) { /* the pointer is already gone */ } }
    if (drag.moved) track.scrollLeft = drag.left - dx;
  });
  const end = () => {
    if (!drag) return; const d = drag; drag = null;
    try { track.releasePointerCapture(d.id); } catch (_) { /* already released */ }
    delete track.dataset.dragging;
    if (d.moved) { swallow = true; clearTimeout(timer); timer = setTimeout(() => { swallow = false; }, 80); const x0 = track.children[0] ? track.children[0].offsetLeft : 0, at = track.scrollLeft; to([...track.children].map((t) => t.offsetLeft - x0).reduce((p, x) => (Math.abs(x - at) < Math.abs(p - at) ? x : p), 0)); }
  };
  track.addEventListener("pointerup", end); track.addEventListener("pointercancel", end); track.addEventListener("lostpointercapture", end);
  track.addEventListener("click", (e) => { if (swallow) { e.stopPropagation(); e.preventDefault(); swallow = false; } }, true);
  /* keyboard: Tab reaches every item (focus scrolls it into view); the arrow keys move between neighbours */
  track.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const items = [...track.children], i = items.indexOf(e.target.closest(".tile")), next = i < 0 ? null : items[i + (e.key === "ArrowRight" ? 1 : -1)];
    if (next) { e.preventDefault(); next.focus(); }
  });
}

/* Label marquee: a label wider than its line moves, everything else stays still. One Web Animation per overflowing label (transform only,
   no layout, no timers), paused by a single IntersectionObserver while the label is off screen, clipped by the carousel or in a hidden card.
   Measured only when the markup or the strip's width changed (host._mqDirty). Reduced motion keeps the ellipsis; the full text is always in
   the DOM and in the title. Speed and pauses are the owner's: MQ_SPEED px/s, MQ_PAUSE ms at each end, then a smooth return. */
const MQ_SPEED = 22, MQ_PAUSE = 2000, MQ_FADE = 14;
function infoMarqueeReset(host) {
  const m = host._mq; if (!m) return;
  for (const e of m.map.values()) e.anim.cancel();
  m.map.clear(); m.io.disconnect();
}
function infoMarqueeUpdate(host, track) {
  const reduce = !!(host._mqMedia && host._mqMedia.matches), canAnimate = !reduce && typeof Element.prototype.animate === "function" && typeof IntersectionObserver === "function";
  let m = host._mq;
  if (m) for (const [l, e] of m.map) if (!l.isConnected) { e.anim.cancel(); m.io.unobserve(l); m.map.delete(l); }
  for (const label of track.querySelectorAll(".l")) {
    const span = label.firstElementChild; if (!span) continue;
    const text = span.offsetWidth, room = label.clientWidth, over = room > 0 && text > room + 1, old = m && m.map.get(label);
    if (!over || !canAnimate) { if (old) { old.anim.cancel(); m.io.unobserve(label); m.map.delete(label); } label.toggleAttribute("data-mq", false); continue; }
    const dist = text - room + MQ_FADE;
    if (old && old.dist === dist) continue;
    if (!m) m = host._mq = { map: new Map(), io: new IntersectionObserver((list) => { for (const x of list) { const e = m.map.get(x.target); if (e) { if (x.isIntersecting) e.anim.play(); else e.anim.pause(); } } }) };
    if (old) old.anim.cancel();
    const travel = dist / MQ_SPEED * 1000, total = 2 * MQ_PAUSE + 2 * travel, a = MQ_PAUSE / total, b = (MQ_PAUSE + travel) / total, c = (2 * MQ_PAUSE + travel) / total;
    const anim = span.animate([{ transform: "translateX(0)", offset: 0 }, { transform: "translateX(0)", offset: a, easing: "ease-in-out" }, { transform: "translateX(" + (-dist) + "px)", offset: b }, { transform: "translateX(" + (-dist) + "px)", offset: c, easing: "ease-in-out" }, { transform: "translateX(0)", offset: 1 }], { duration: total, iterations: Infinity });
    anim.pause(); m.map.set(label, { anim, dist }); label.toggleAttribute("data-mq", true); m.io.observe(label);
  }
}
function infoTilesDestroy(host) {
  if (!host) return;
  if (host._scRO) { host._scRO.disconnect(); host._scRO = null; }
  if (host._mqMedia) { host._mqMedia.removeEventListener("change", host._mqOnMedia); host._mqMedia = null; }
  infoMarqueeReset(host); host._mq = null; host._ibw = false; host._mqDirty = true;
}
/* Next Service tile and its read-only details sheet. The backend (maintenance.py) calculates every deadline; this code only words
   and places what it sends. Days and kilometres of the tile always belong to the same maintenance item. deps: fmtNum(n, d), fmtDate(iso), and for the sheet fmtLong(iso). */
const MS_TONE = { due_soon: "warn", due: "warn", overdue: "bad" };
const MS_STATUS = { ok: "OK", due_soon: "Due soon", due: "Due", overdue: "Overdue", setup_required: "Setup required", unavailable: "Unavailable", disabled: "Disabled" };
const msHas = (n) => n !== null && n !== undefined;
/* the backend counts in km; a car whose odometer shows miles reads whole miles */
const msFar = (n, U) => (U && U.miles ? Math.round(n * U.k) : n);
function msDays(n) { return T(n === 1 ? "{0} day" : "{0} days", n); }
function msLeft(ms, deps) {
  const U = deps.U || haUnits(null), km = ms.remaining_km, d = ms.remaining_days;
  if (ms.status === "overdue") return msHas(km) && km < 0 ? U.t("{0} km overdue", deps.fmtNum(msFar(-km, U), 0)) : T(d === -1 ? "{0} day overdue" : "{0} days overdue", deps.fmtNum(-d, 0));
  if (ms.status === "due") return T("Service due");
  const parts = [];
  if (msHas(km)) parts.push(U.t("{0} km", deps.fmtNum(msFar(km, U), 0)));
  if (msHas(d)) parts.push(msDays(d));
  return parts.join(" · ");
}
function maintenanceTile(ms, deps) {
  if (!ms || ms.status === "disabled") return null;
  const U = deps.U || haUnits(null);
  let value, sub = "", spoken = ""; /* sub is short so the tile stays as narrow as its neighbours; the aria-label says it in full */
  if (ms.status === "setup_required" || !ms.item) value = T("Setup required");
  else if (ms.status === "unavailable") value = T("Unavailable");
  else if (ms.status === "due" || ms.status === "overdue") value = msLeft(ms, deps);
  else if (msHas(ms.remaining_km)) { value = U.t("{0} km", deps.fmtNum(msFar(ms.remaining_km, U), 0)); if (msHas(ms.remaining_days)) { sub = "· " + T("{0} d", ms.remaining_days); spoken = msDays(ms.remaining_days) + " " + T("remaining"); } }
  else { value = msDays(ms.remaining_days); if (ms.time_only && ms.due_date) sub = deps.fmtDate(ms.due_date); }
  const tone = MS_TONE[ms.status] || "", att = ms.attention > 0;
  const label = T("Next service") + (att ? " · " + T("{0} more need attention", ms.attention) : "");
  const [vn, vu] = infoSplit(value), extra = sub ? ` <span class="sub">${esc(sub)}</span>` : "";
  return `<div class="tile" data-ms${tone ? ` data-tone="${tone}"` : ""} role="button" tabindex="0" aria-label="${esc(label + ": " + value + (sub ? ", " + (spoken || sub) : ""))}">${ico("wrench")}<div>${infoValue(vn, vu, extra)}<div class="l" title="${esc(T("Next service"))}"><span>${esc(T("Next service"))}</span></div></div>${att ? '<i class="cpd" aria-hidden="true"></i>' : ""}</div>`;
}
/* ── The Service Timeline: one compact summary and the service groups, the same markup and styles in the card's sheet and in
   the Control Center's Maintenance workspace (through __DEEPAL_COMPANION_UI.maintenance). The backend decides which items
   share a deadline (service_groups in maintenance.py), their order and every figure; this only words and places them.
   d: { t, num(n), date(iso), icon(name, class), itemIcon(id), chip(status) optional, pick: true when an item opens its editor,
   U: the car's units (haUnits; km when absent) and then t is U.t }. */
const MV_STATUS = { ...MS_STATUS, ok: "On track" };
const mvPill = (status, d) => KIT.pill(d.t(MV_STATUS[status] || status), { tone: MS_TONE[status] || (status === "ok" ? "ok" : ""), tag: "span" });
const mvChip = (status, d) => `<span class="mv-chip" data-tone="${MS_TONE[status] || (status === "ok" ? "ok" : "off")}">${esc(d.t(MV_STATUS[status] || status))}</span>`;
function mvDays(n, d) { return n < 0 ? d.t(n === -1 ? "{0} day overdue" : "{0} days overdue", d.num(-n)) : d.t(n === 1 ? "{0} day remaining" : "{0} days remaining", d.num(n)); }
function mvKm(n, d) { return n < 0 ? d.t("{0} km overdue", d.num(msFar(-n, d.U))) : d.t("{0} km remaining", d.num(msFar(n, d.U))); }
/* One deadline as a ring: what is left of its interval. The share, the status and the figure all come from the backend; a
   figure that is not known leaves the ring empty and is never shown as 0. */
function mvRing(ms, d, days) {
  const left = days ? ms.remaining_days : ms.remaining_km, used = days ? ms.days_used : ms.km_used, known = msHas(left), late = known && left < 0;
  const tone = MS_TONE[(days ? ms.days_status : ms.km_status) || (late ? "overdue" : left === 0 ? "due" : "ok")] || (days ? "service" : "ok");
  const at = days ? d.date(ms.due_date) : msHas(ms.due_km) ? d.t("at {0} km", d.num(msFar(ms.due_km, d.U))) : "";
  const say = !known ? d.t("Mileage unavailable") : days ? mvDays(left, d) : mvKm(left, d);
  const word = days && left === 0, unit = days ? (Math.abs(left) === 1 ? (late ? "day overdue" : "day left") : late ? "days overdue" : "days left") : late ? "km overdue" : "km left";
  const ring = KIT.ring({ n: 44, size: 150, tone, off: !known, to: late ? 1 : known && msHas(used) ? Math.max(left > 0 ? 1 / 44 : 0, 1 - used) : 0, word,
    value: !known ? "\u2014" : word ? d.t("Today") : d.num(days ? Math.abs(left) : msFar(Math.abs(left), d.U)), sub: !known ? d.t("no reading") : word ? "" : d.t(unit), label: [say, at].filter(Boolean).join(", ") });
  return `<div data-meter="${days ? "time" : "distance"}"${late ? ' data-tone="bad"' : ""}>${ring}${at ? `<p class="dk-note" data-center aria-hidden="true">${esc(at)}</p>` : ""}</div>`;
}
function maintenanceSummary(ms, d) {
  const time = msHas(ms.remaining_days), far = !ms.time_only && (msHas(ms.remaining_km) || msHas(ms.due_km) || ms.mileage_unavailable);
  return `<section class="dk-card mv-sum" data-hero data-tone="${MS_TONE[ms.status] || ""}" aria-label="${esc(d.t("Next scheduled service"))}"><div class="dk-hl"><div><h3>${esc(d.t(ms.name))}</h3><p class="dk-note">${esc(d.t(time && far ? "Whichever comes first" : "Next scheduled service"))}</p></div>${mvPill(ms.status, d)}</div>
    <div class="mv-rings">${time ? mvRing(ms, d, true) : ""}${far ? mvRing(ms, d, false) : ""}</div>
    ${ms.attention ? KIT.box(d.t(ms.attention === 1 ? "{0} other item needs earlier attention: {1}" : "{0} other items need earlier attention: {1}", ms.attention, d.t(ms.attention_item || "")), { icon: d.icon("alert") }) : ""}</section>`;
}
/* Nothing to count from yet: one question instead of an empty page. record / fresh / list are the ready buttons of the place that shows it. */
function maintenanceEmpty(ms, d, { record = "", fresh = "", list = "", note = "" } = {}) {
  const off = ms && ms.item === null; /* every item is switched off: a recorded service would not start a deadline */
  return `<section class="mv-empty" data-hero>${KIT.ring({ n: 44, size: 150, tone: "service", icon: d.icon("wrench") })}<div><h3>${esc(d.t(off ? "No item is followed" : "When was the last service?"))}</h3><p class="dk-note" data-center>${esc(d.t(off ? "Switch on the items you want to follow in the schedule." : "The next one is worked out from there."))}</p></div>${note ? `<p class="dk-note" data-center>${esc(note)}</p>` : off ? list : record + fresh}</section>`;
}
/* `open` holds what the reader opened or closed (key -> boolean). Without a choice every group starts closed, on the card and on
   the Maintenance page alike. */
function maintenanceGroups(groups, items, d, open = new Map()) {
  const byId = new Map((items || []).map((x) => [x.id, x])), name = (id) => d.t(byId.get(id)?.name || id);
  return `<div class="mv-groups dk-list">${groups.map((g) => {
    const n = g.items.length, setup = g.key === "setup", tone = MS_TONE[g.status] || (g.status === "ok" ? "" : "off"), count = d.t(n === 1 ? "{0} item" : "{0} items", d.num(n));
    const title = setup ? d.t("Setup required") : g.time_only ? (n === 1 ? name(g.items[0]) : d.t("Time-based service")) : msHas(g.due_km) ? d.t("{0} km service", d.num(msFar(g.due_km, d.U))) : d.t("Scheduled service");
    const sub = [g.due_date ? d.date(g.due_date) : "", count].filter(Boolean).join(" · ");
    const row = (id) => { const inner = `${d.itemIcon(id)}<span>${esc(name(id))}</span>`; return d.pick ? `<button type="button" class="mv-item" data-item="${esc(id)}">${inner}${d.icon("chevron", "mv-go")}</button>` : `<div class="mv-item">${inner}</div>`; };
    return `<details class="mv-g" data-mg="${esc(g.key)}" data-tone="${tone}"${open.get(g.key) ? " open" : ""}><summary><i class="mv-dot" aria-hidden="true"></i><span class="mv-gt"><b>${esc(title)}</b><small>${esc(sub)}</small></span>${tone && !setup ? mvChip(g.status, d) : ""}${KIT.chev(true)}</summary><div class="mv-items">${g.items.map(row).join("")}</div></details>`;
  }).join("")}</div>`;
}
/* which groups are open now, read before the markup is written again */
function maintenanceOpen(root, seen) { for (const g of root.querySelectorAll("details[data-mg]")) seen.set(g.dataset.mg, g.open); return seen; }
function maintenanceCss() {
  const ink = (v) => `color-mix(in srgb,rgb(var(--ds-${v})) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))`;
  return `.mv-sum{gap:16px}.mv-sum h3{margin:0;font-size:18px;line-height:1.25;font-weight:720;letter-spacing:-.01em;color:var(--primary-text-color);overflow-wrap:anywhere}.mv-sum .dk-hl .dk-note{margin-top:2px}
.mv-rings{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:12px;width:100%;max-width:460px;margin:0 auto}.mv-rings>div{display:grid;align-content:start;gap:10px;min-width:0}
.mv-rings .dk-ring{width:min(150px,100%)}.mv-rings .dk-mid b:is([data-len=m],[data-len=s]){font-size:16.5cqi}.mv-rings .dk-mid b[data-len=w]{font-size:15cqi}.mv-rings .dk-mid small{font-size:clamp(11.5px,8.4cqi,13.5px);line-height:1.2;color:var(--primary-text-color)}
.mv-empty{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;padding:6px 0 0}.mv-empty h3{margin:0;font-size:18px;line-height:1.3;font-weight:720;text-align:center;color:var(--primary-text-color);text-wrap:balance}.mv-empty .dk-note[data-center]{margin-top:5px}.mv-empty .dk-mid :is(.i,ha-icon){--is:34px;--mdc-icon-size:34px}a.dk-go{text-decoration:none}
.mv-chip{flex:none;padding:3px 10px;border-radius:999px;font-size:11.5px;font-weight:650;white-space:nowrap;color:var(--ds-fg2,var(--secondary-text-color));background:var(--cp-off-bg);box-shadow:inset 0 0 0 1px var(--cp-off-line,var(--divider-color))}
${["ok", "warn", "bad"].map((v) => `.mv-chip[data-tone=${v}]{color:color-mix(in srgb,${ink(v)} 78%,var(--primary-text-color,currentColor));background:rgba(var(--ds-${v}),.1);box-shadow:inset 0 0 0 1px rgba(var(--ds-${v}),.36)}`).join("")}
.mv-g{min-width:0}
.mv-g>summary{display:flex;align-items:center;gap:12px;min-height:58px;padding:9px 14px;box-sizing:border-box;list-style:none;cursor:pointer}.mv-g>summary::-webkit-details-marker{display:none}.mv-g>summary:focus-visible{outline:2px solid var(--cp-accent);outline-offset:-3px;border-radius:14px}
.mv-dot{flex:none;width:9px;height:9px;border-radius:50%;background:rgb(var(--ds-ok))}.mv-g:is([data-mg=setup],[data-tone=off]) .mv-dot{background:var(--ds-fg2,var(--secondary-text-color))}.mv-g[data-tone=warn] .mv-dot{background:rgb(var(--ds-warn))}.mv-g[data-tone=bad] .mv-dot{background:rgb(var(--ds-bad))}
.mv-gt{flex:1;min-width:0}.mv-gt b{display:block;font-size:14px;font-weight:650;color:var(--ds-fg,var(--primary-text-color));overflow-wrap:anywhere}.mv-gt small{display:block;margin-top:2px;font-size:12px;color:var(--ds-fg2,var(--secondary-text-color))}
.mv-items{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));column-gap:22px;margin:0 14px 12px 18px;padding:0 0 0 16px;border-left:1px solid var(--cp-off-line,var(--divider-color))}
.mv-item{display:flex;align-items:center;gap:10px;width:100%;min-height:36px;padding:4px 0;border:0;background:none;color:var(--ds-fg,var(--primary-text-color));font:inherit;font-size:13.5px;text-align:left}.mv-item>span{flex:1;min-width:0;overflow-wrap:anywhere}.mv-item :is(.i,ha-icon){--is:17px;--mdc-icon-size:17px;flex:none;color:var(--ds-fg2,var(--secondary-text-color))}
button.mv-item{min-height:44px;cursor:pointer}button.mv-item:focus-visible{outline:2px solid var(--cp-accent);outline-offset:-2px;border-radius:8px}`;
}
/* The card's read-only sheet. `write` is the card's box writer; what the reader opened stays open through a data update and
   starts fresh each time the sheet opens. */
const MV_ICONS = { alert: "alert", chevron: "chevr", wrench: "wrench" };
const MV_ITEM_ICONS = [[/oil/, "drop"], [/filter/, "fan"], [/spark|hv_|battery|electrical/, "bolt"], [/thermostat|coolant/, "thermo"], [/fuel|carbon/, "fuel"], [/brake|handbrake/, "brake"], [/tyre|wheel/, "tire"], [/steering/, "steering"], [/ac_|condenser|climate/, "snow"], [/engine/, "engine"], [/drivetrain/, "car"]];
function maintenanceSheetPaint(box, ms, deps, write) {
  const live = box._html && box._first && box.firstElementChild === box._first && box.querySelector(".mv-groups");
  const seen = live ? maintenanceOpen(box, new Map()) : new Map();
  const U = deps.U || haUnits(null), d = { t: U.t, U, num: (n) => deps.fmtNum(n, 0), date: deps.fmtLong, icon: (n, c) => ico(MV_ICONS[n], c), itemIcon: (id) => ico((MV_ITEM_ICONS.find(([re]) => re.test(id)) || [0, "wrench"])[1]) };
  /* the card only reads: every button is a link to the place in the Control Center that does it */
  const go = (kind, text, quiet) => `<a class="dk-go"${quiet ? " data-quiet" : ""} href="/deepal-companion#${kind}"><span>${esc(T(text))}</span></a>`;
  const off = !ms || ms.status === "disabled", ready = !off && ms.item && ms.status !== "setup_required", open = go("maintenance", "Open Maintenance page", true);
  const groups = !off && ms.groups && ms.groups.some((g) => g.key !== "setup") ? KIT.label(T("Service timeline")) + maintenanceGroups(ms.groups, ms.items, d, seen) : "";
  const body = off ? KIT.note(T(ms ? "Maintenance is disabled" : "Loading\u2026")) + open
    : ready ? maintenanceSummary(ms, d) + groups + (ms.groups ? "" : KIT.note(T("Restart Home Assistant to load the updated Companion backend."))) + open
      : maintenanceEmpty(ms, d, { record: go("control-center/record", "Record Service"), fresh: go("control-center/maintenance-new", "It is new, none has been done", true), list: open, note: deps.admin === false ? T("Only an administrator can change maintenance.") : "" }) + groups;
  write(`${sheetHd("wrench", T("Maintenance"), "")}<div class="msbody dk">${body}</div>`);
}
