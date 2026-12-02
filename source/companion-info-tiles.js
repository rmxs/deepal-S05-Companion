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
