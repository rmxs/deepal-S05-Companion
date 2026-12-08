/* Information Tiles component: the tile markup of the Info section (built-in items from INFO_ITEMS in the configured order and
   visibility, then the custom items) and its write into the section. Stateless: the card passes the configuration and these
   lookups (deps): hasFuel(), chargerLimitTile(), plan() -> {on, text} | null, numeric(id) -> {v, stale}, str(id), fmtNum(n, d),
   unit(id), entityId(id), entity(id). Taps and keys on the tiles (data-ent, data-plan, data-tap, data-hold) stay with the card's
   shared handlers; INFO_ITEMS stays in card.js because Statistics and the settings use it too. */
function infoTilesMarkup(c, deps) {
  const tiles = [];
  for (const id of c.info_order.filter(id=>(c.info||[]).includes(id))) {
    const it = INFO_ITEMS[id]; if (!it) continue;
    if (id === "charger_limit") { const ct = deps.chargerLimitTile(); if (ct) tiles.push(ct); continue; }
    if (id === "next_service") { const mt = maintenanceTile(deps.maintenance(), deps); if (mt) tiles.push(mt); continue; }
    if ((id === "fuel_level" || id === "fuel_volume") && !deps.hasFuel()) continue;
    if (id === "charge_plan") {
      const plan = deps.plan(); if (!plan) continue;
      tiles.push(`<div class="tile" data-plan role="button" tabindex="0">${ico("plan")}<div><div class="v">${esc(plan.text)}</div><div class="l">${esc(T("Charge plan"))}</div></div>${plan.on ? '<i class="cpd"></i>' : ""}</div>`);
      continue;
    }
    const { v: n } = it[3] === null ? { v: null } : deps.numeric(it[0]);
    const s = deps.str(it[0]);
    if (s === null && n === null) continue;
    const val = it[3] === null ? (s === null ? "--" : stateText(s)) : n === null ? "--" : `${deps.fmtNum(n, it[3])} ${deps.unit(it[0])}`.trim();
    tiles.push(`<div class="tile" data-ent="${esc(deps.entityId(it[0]))}" role="button" tabindex="0">${ico(it[2])}<div><div class="v">${esc(val)}</div><div class="l">${esc(T(it[1]))}</div></div></div>`);
  }
  for (const x of c.info_custom || []) {
    const o = deps.entity(x.entity), n = o ? parseFloat(o.state) : NaN;
    const val = !o || BAD.includes(o.state) ? "--" : Number.isFinite(n) ? `${deps.fmtNum(n, 1)} ${o.attributes?.unit_of_measurement || x.unit || ""}`.trim() : stateText(o.state);
    tiles.push(`<div class="tile" data-ent="${esc(x.entity)}" role="button" tabindex="0"${x.tap_action ? ` data-tap="${esc(JSON.stringify(x.tap_action))}"` : ""}${x.hold_action ? ` data-hold="${esc(JSON.stringify(x.hold_action))}"` : ""}>${ico(x.icon || "info")}<div><div class="v">${esc(val)}</div><div class="l">${esc(x.label || o?.attributes?.friendly_name || x.entity)}</div></div></div>`);
  }
  return tiles;
}
/* The section is hidden when it has no tiles or the user hid it. */
function infoTilesPaint(host, tiles, hidden) {
  host.innerHTML = tiles.join("");
  host.toggleAttribute("data-off", !tiles.length || hidden);
}

/* Next Service tile and its read-only details sheet. The backend (maintenance.py) calculates every deadline; this code only words
   and places what it sends. Days and kilometres of the tile always belong to the same maintenance item. deps: fmtNum(n, d), fmtDate(iso). */
const MS_TONE = { due_soon: "warn", due: "warn", overdue: "bad" };
const MS_STATUS = { ok: "OK", due_soon: "Due soon", due: "Due", overdue: "Overdue", setup_required: "Setup required", unavailable: "Unavailable", disabled: "Disabled" };
const MS_ORDER = { overdue: 0, due: 1, due_soon: 2, ok: 3, unavailable: 4, setup_required: 5 };
const msHas = (n) => n !== null && n !== undefined;
function msDays(n) { return T(n === 1 ? "{0} day" : "{0} days", n); }
function msLeft(ms, deps) {
  const km = ms.remaining_km, d = ms.remaining_days;
  if (ms.status === "overdue") return msHas(km) && km < 0 ? T("{0} km overdue", deps.fmtNum(-km, 0)) : T(d === -1 ? "{0} day overdue" : "{0} days overdue", deps.fmtNum(-d, 0));
  if (ms.status === "due") return T("Service due");
  const parts = [];
  if (msHas(km)) parts.push(T("{0} km", deps.fmtNum(km, 0)));
  if (msHas(d)) parts.push(msDays(d));
  return parts.join(" · ");
}
function maintenanceTile(ms, deps) {
  if (!ms || ms.status === "disabled") return null;
  let value, sub = "", spoken = ""; /* sub is short so the tile stays as narrow as its neighbours; the aria-label says it in full */
  if (ms.status === "setup_required" || !ms.item) value = T("Setup required");
  else if (ms.status === "unavailable") value = T("Unavailable");
  else if (ms.status === "due" || ms.status === "overdue") value = msLeft(ms, deps);
  else if (msHas(ms.remaining_km)) { value = T("{0} km", deps.fmtNum(ms.remaining_km, 0)); if (msHas(ms.remaining_days)) { sub = "· " + T("{0} d", ms.remaining_days); spoken = msDays(ms.remaining_days) + " " + T("remaining"); } }
  else { value = msDays(ms.remaining_days); if (ms.time_only && ms.due_date) sub = deps.fmtDate(ms.due_date); }
  const tone = MS_TONE[ms.status] || "", att = ms.attention > 0;
  const label = T("Next service") + (att ? " · " + T("{0} more need attention", ms.attention) : "");
  return `<div class="tile" data-ms${tone ? ` data-tone="${tone}"` : ""} role="button" tabindex="0" aria-label="${esc(label + ": " + value + (sub ? ", " + (spoken || sub) : ""))}">${ico("wrench")}<div><div class="v">${esc(value)}${sub ? ` <span class="sub">${esc(sub)}</span>` : ""}</div><div class="l">${esc(T("Next service"))}</div></div>${att ? '<i class="cpd" aria-hidden="true"></i>' : ""}</div>`;
}
function maintenanceSheetHtml(ms, deps) {
  const row = (x) => {
    const left = msLeft(x, deps), tone = MS_TONE[x.status] || "";
    const due = [x.due_date ? deps.fmtDate(x.due_date) : "", msHas(x.due_km) ? T("{0} km", deps.fmtNum(x.due_km, 0)) : ""].filter(Boolean).join(" · ");
    return `<div class="msr" ${tone ? `data-tone="${tone}"` : ""}><span>${esc(T(x.name))}</span><b>${esc(left || T(MS_STATUS[x.status] || x.status))}</b><small>${esc(due)}</small></div>`;
  };
  const items = (ms?.items || []).slice().sort((a, b) => (MS_ORDER[a.status] ?? 6) - (MS_ORDER[b.status] ?? 6));
  const urgent = items.filter((x) => MS_TONE[x.status]);
  const lead = ms && ms.item ? [
    [T("Next scheduled service"), T(ms.name)], [T("Status"), T(MS_STATUS[ms.status] || ms.status)],
    [T("Remaining days"), msHas(ms.remaining_days) ? msDays(ms.remaining_days) : "–"],
    [T("Remaining kilometres"), msHas(ms.remaining_km) ? T("{0} km", deps.fmtNum(ms.remaining_km, 0)) : "–"],
    [T("Due date"), ms.due_date ? deps.fmtDate(ms.due_date) : "–"], [T("Due mileage"), msHas(ms.due_km) ? T("{0} km", deps.fmtNum(ms.due_km, 0)) : "–"]] : [];
  return `${sheetHd("wrench", T("Maintenance"), "")}<div class="msbody">`
    + (lead.length ? `<div class="msgrid">${lead.map(([k, v]) => `<div><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join("")}</div>` : `<p class="mshint">${esc(T("Setup required"))}</p>`)
    + (urgent.length ? `<h4>${esc(T("Needs attention"))}</h4>${urgent.map(row).join("")}` : "")
    + (items.length ? `<h4>${esc(T("All enabled items"))}</h4>${items.map(row).join("")}` : "")
    + `<a class="msopen" href="/deepal-companion#maintenance">${esc(T("Open Maintenance page"))}</a></div>`;
}
