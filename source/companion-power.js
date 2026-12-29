/* Power window: whether the car is on, since when, and the times it was on during the last seven days. One instance per card; it owns the open
   panel, the chosen day and the last answer of the recorder. Home Assistant writes "unknown" or "unavailable" when it restarts or loses the
   sensor. A short one between two equal states is not a change of the car, so it is left out; a longer one is drawn as missing, never guessed. */
const POWER_GAP = 10 * 60000, POWER_DAYS = 7;
/* rows of the recorder -> [{ s, from, to }], each a stretch of one state; s is null where nothing is known */
function powerSpans(rows, now) {
  const at = (r) => (typeof (r.lc ?? r.lu) === "number" ? (r.lc ?? r.lu) * 1000 : Date.parse(r.last_changed ?? r.last_updated)), out = [];
  const list = (rows || []).map((r) => ({ t: at(r), v: r.s ?? r.state })).filter((r) => Number.isFinite(r.t) && r.v !== undefined).sort((a, b) => a.t - b.t);
  list.forEach((r, i) => {
    const s = BAD.includes(r.v) ? null : r.v, to = i + 1 < list.length ? list[i + 1].t : now, last = out.at(-1), prev = out.at(-2);
    if (last && last.s === s) { last.to = to; return; }
    if (last && last.s === null && prev && prev.s === s && last.to - last.from <= POWER_GAP) { out.pop(); prev.to = to; return; }
    out.push({ s, from: r.t, to });
  });
  return out;
}
class CompanionPower {
  constructor(deps) { this.deps = deps; this.el = null; this.day = null; this.spans = null; this.seen = undefined; }
  render(box, id) {
    this.id = id;
    if (!this.el || !box.contains(this.el)) {
      box.className = "box wide nfp stp-sheet";
      box.innerHTML = sheetHd("engine", T("Power"));
      box.querySelector(".hd [data-close]")?.insertAdjacentHTML("beforebegin", `<button class="x" data-pwmore aria-label="${esc(T("More details"))}" title="${esc(T("More details"))}">${ico("info")}</button>`);
      const d = document.createElement("div"); d.className = "stpanel pw"; d.innerHTML = loaderHtml("engine");
      box.appendChild(d); this.el = d; this.day = null; this.seen = this.deps.entity(id)?.state; this.load(d);
    } else if (this.seen !== this.deps.entity(id)?.state) { this.seen = this.deps.entity(id)?.state; this.load(this.el); }
  }
  close() { this.el = null; }
  click(e) {
    if (e.target.closest("[data-pwmore]")) { this.deps.more(this.id); return true; }
    const b = e.target.closest("[data-pwday]"); if (!b || !this.el) return false;
    this.day = Number(b.dataset.pwday); this.paint(); this.el.querySelector(`[data-pwday="${this.day}"]`)?.focus({ preventScroll: true }); return true;
  }
  async load(d) {
    const now = Date.now(), h = this.deps.rawHass() || this.deps.hass(), f = haFmt(h);
    try {
      const r = await h.callWS({ type: "history/history_during_period", start_time: new Date(f.dayStart(now, 1 - POWER_DAYS)).toISOString(), end_time: new Date(now).toISOString(), entity_ids: [this.id], include_start_time_state: true, significant_changes_only: false, minimal_response: true, no_attributes: true });
      if (this.el !== d) return;
      this.spans = powerSpans(r && r[this.id], now); this.paint();
    } catch (_) { if (this.el === d) d.innerHTML = `<div class="stblank"><b>${esc(T("Could not load the history."))}</b></div>`; }
  }
  time(ms) { const m = Math.round(ms / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24); return m < 1 ? T("< 1 min") : d ? T("{0} d", d) + " " + T("{0} h", h % 24) : h ? T("{0} h {1} min", h, m % 60) : T("{0} min", m); }
  paint() {
    const now = Date.now(), f = haFmt(this.deps.rawHass() || this.deps.hass()), spans = this.spans || [], state = this.deps.entity(this.id)?.state, last = spans.at(-1), known = !BAD.includes(state) && state !== undefined;
    const first = f.dayStart(now, 1 - POWER_DAYS), since = known && last && last.s === state ? last.from : NaN, older = since <= first;
    const name = (i) => (i === 0 ? T("Today") : i === 1 ? T("Yesterday") : f.weekdayShort(f.dayStart(now, -i)));
    const when = !Number.isFinite(since) ? "" : older ? T("for more than {0} days", POWER_DAYS - 1) : T("for {0}", this.time(now - since)), at = !Number.isFinite(since) || older ? "" : (since >= f.dayStart(now, -1) ? name(since >= f.dayStart(now) ? 0 : 1) + ", " + f.hm(since) : f.wdh(since));
    if (!spans.length) { this.el.innerHTML = `<div class="sth"><div${known ? "" : " data-none"}><b${known && T(stateText(state)).length > 5 ? " data-long" : ""}>${esc(known ? T(stateText(state)) : "—")}</b></div><small class="pws"><b></b></small></div><div class="stblank"><b>${esc(T("No readings yet"))}</b></div>`; return; }
    if (spans[0].from > first) spans.unshift({ s: null, from: first, to: spans[0].from }); /* older than what the recorder still holds: missing, not off */
    const days = Array.from({ length: POWER_DAYS }, (_, i) => {
      const a = f.dayStart(now, -i), z = f.dayStart(now, 1 - i), cut = (s) => ({ s: s.s, from: Math.max(s.from, a), to: Math.min(s.to, z), open: s === last }), part = spans.filter((s) => s.to > a && s.from < z).map(cut), on = part.filter((s) => s.s === "on");
      return { i, a, z, on, gaps: part.filter((s) => s.s === null && s.to - s.from > POWER_GAP), sum: on.reduce((x, s) => x + s.to - s.from, 0) };
    });
    if (this.day === null) this.day = (days.find((x) => x.on.length) || days[0]).i; /* opens on the newest day with something to show */
    const pos = (x, t) => ((t - x.a) / (x.z - x.a) * 100).toFixed(2), bar = (x, s, c) => `<i class="${c}" style="left:${pos(x, s.from)}%;width:${(pos(x, s.to) - pos(x, s.from)).toFixed(2)}%"></i>`;
    const row = (x) => `<button type="button" class="pwd" data-pwday="${x.i}" aria-pressed="${x.i === this.day}" aria-label="${esc(name(x.i) + ": " + (x.on.length ? this.time(x.sum) : T("Not on")))}"><span>${esc(name(x.i))}</span><span class="pwt"${x.i ? "" : ` style="--now:${pos(x, now)}%"`}>${x.gaps.map((s) => bar(x, s, "gap")).join("")}${x.on.map((s) => bar(x, s, "on")).join("")}</span><b${x.on.length ? "" : " data-none"}>${x.on.length ? esc(this.time(x.sum)) : "—"}</b></button>`;
    const sel = days[this.day], hours = [0, 6, 12, 18].map((h) => KIT.hour(f.hm(sel.a + h * 36e5)));
    const title = this.day < 2 ? name(this.day) + ", " + f.dm(sel.a) : f.wdm(sel.a), n = sel.on.length;
    const list = n ? `<div class="dk-list">${[...sel.on].reverse().map((s) => KIT.row({ title: `${f.hm(s.from)} – ${s.open ? T("now") : f.hm(s.to)}`, end: `<span class="dk-v" data-strong>${esc(this.time(s.to - s.from))}</span>` })).join("")}</div>` : KIT.note(sel.gaps.length ? T("Some readings are missing on this day.") : T("The car was not on this day."));
    this.el.innerHTML = `<div class="sth"><div${known ? "" : " data-none"}><b${known && T(stateText(state)).length > 5 ? " data-long" : ""}>${esc(known ? T(stateText(state)) : "—")}</b></div><small class="pws"><b>${esc(when)}</b>${esc(at)}</small></div>
      <div class="stc pwc">${days.map(row).join("")}<div class="pwx" aria-hidden="true">${hours.map((h) => `<span>${esc(h)}</span>`).join("")}</div></div>
      <div class="dk">${KIT.label(title, n ? `<span>${esc(T(n === 1 ? "on {0} time" : "on {0} times", n))} · ${esc(this.time(sel.sum))}</span>` : "")}${list}</div>
      <p class="hint stnote">${esc(T("Brief interruptions, such as a Home Assistant restart, are left out."))}</p>`;
  }
}
