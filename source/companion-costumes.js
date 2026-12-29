/* Costumes: a holiday or seasonal look for the car in the Car View, from the side (3/4) and from above. The setting "car_costume" names one, or "auto" follows the calendar below.
   Christmas is drawn by companion-xmas.js and Tron by companion-tron.js; every other costume is a handful of transparent pictures placed in the car's own
   box (750x500 from the side, 750x750 from above, where the card turns it), so they fit every colour and wheel. It reads the doors and windows like the car's layers do and never sends a command. */
const COSTUMES = [["xmas", "Christmas"], ["newyear", "New Year"], ["carnival", "Carnival"], ["bunny", "Easter bunny"], ["summer", "Summer"], ["halloween", "Halloween"], ["ghost", "Ghost"], ["tron", "Tron"]];

/* ---- the calendar of "auto": the one place with the periods. They must never overlap (tests/test_costumes.cjs checks many years).
   from and to are the first and the last day: "MM-DD", or days counted from Easter Sunday, for Orthodox and Western Easter. "in" limits a period to some countries.
   A costume without a period, like Tron, is worn only when it is chosen. */
const COSTUME_ORTHODOX = ["GR", "CY", "BG", "RO", "RS"];
const COSTUME_PERIODS = [
  { id: "xmas", from: "12-01", to: "12-29" },
  { id: "newyear", from: "12-30", to: "01-06" },
  /* Greece and Cyprus: Tsiknopempti to Clean Monday. The others: Thursday to Shrove Tuesday, only where carnival is kept. */
  { id: "carnival", easter: { orthodox: [-59, -48], western: [-52, -47] }, in: ["GR", "CY", "DE", "AT", "CH", "IT", "ES", "PT", "FR", "BE", "NL"] },
  { id: "bunny", easter: { orthodox: [-7, 1], western: [-7, 1] } }, /* Palm Sunday to Easter Monday */
  { id: "summer", from: "06-01", to: "08-31" },
  { id: "halloween", from: "10-20", to: "10-29" },
  { id: "ghost", from: "10-30", to: "10-31" },
];
const COSTUME_DAY = 864e5;
/* Easter Sunday as UTC midnight. Western: the Gregorian computus. Orthodox: the Julian one, moved to today's calendar (13 days until 2099). */
function costumeEaster(year, orthodox) {
  if (orthodox) {
    const d = (19 * (year % 19) + 15) % 30, e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7, n = d + e + 114;
    return Date.UTC(year, Math.floor(n / 31) - 1, n % 31 + 1 + 13);
  }
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return Date.UTC(year, Math.floor(n / 31) - 1, n % 31 + 1);
}
const costumeIso = (t) => new Date(t).toISOString().slice(0, 10);
const costumeOrthodox = (country) => COSTUME_ORTHODOX.includes(country);
/* The periods as real dates, each one running now or the next to come, in the order they come. day is YYYY-MM-DD. */
function costumeCalendar(day, country) {
  const year = Number(String(day || "").slice(0, 4)); if (!year) return [];
  const way = costumeOrthodox(country) ? "orthodox" : "western";
  return COSTUME_PERIODS.filter((p) => !p.in || p.in.includes(country)).map((p) => {
    for (let y = year - 1; ; y++) {
      const e = p.easter ? costumeEaster(y, way === "orthodox") : 0;
      const from = p.easter ? costumeIso(e + p.easter[way][0] * COSTUME_DAY) : `${y}-${p.from}`;
      const to = p.easter ? costumeIso(e + p.easter[way][1] * COSTUME_DAY) : `${p.to < p.from ? y + 1 : y}-${p.to}`;
      if (to >= day) return { id: p.id, from, to };
    }
  }).sort((a, b) => (a.from < b.from ? -1 : 1));
}
const costumeOfDay = (day, country) => costumeCalendar(day, country).find((p) => p.from <= day)?.id || "none";
const costumeCountry = (hass) => String(hass?.config?.country || "").toUpperCase();
/* a value the card does not know is read as "auto" */
const costumeChoice = (v) => (v === "none" || COSTUMES.some(([id]) => id === v) ? v : "auto");
/* what the setting means today: a costume's name, or "none" */
function costumeNow(choice, hass, now = Date.now()) {
  const v = costumeChoice(choice); if (v !== "auto") return v;
  return costumeOfDay(haDayIso(now, hass), costumeCountry(hass));
}

/* ---- the picture costumes: file, x, y, width, height (% of the car's box), kind of light, 1 = a moving picture with a "-still" first frame.
   Kinds: gl adds light; n1 n2 flicker like fairy lights, c1 c2 like a candle. */
const COSTUME_LAYERS = {
  newyear: [["newyear-spots", 0.0, 20.5, 100.0, 79.5, "gl", 1], ["newyear", 0.0, 0.1, 100.0, 99.9, "", 0], ["newyear-move-1", 51.778, 22.5, 36.333, 37.833, "", 1], ["newyear-move-2", 13.333, 49.667, 11.778, 20.0, "", 1], ["newyear-lights-2", 1.333, 18.1, 96.4, 79.8, "gl n2", 0], ["newyear-lights-1", 2.133, 19.7, 95.6, 76.9, "gl n1", 0]],
  carnival: [["carnival", 0.0, 0.1, 100.0, 99.9, "", 0], ["carnival-move-1", 43.667, 5.5, 24.556, 21.167, "", 1], ["carnival-move-2", 11.556, 39.333, 45.556, 30.167, "", 1], ["carnival-move-3", 58.778, 12.833, 31.667, 54.5, "", 1], ["carnival-blower", 3.667, 43.667, 28.667, 36.833, "", 1]],
  bunny: [["bunny", 0.0, 0.1, 100.0, 99.9, "", 0], ["bunny-move-1", 7.667, 2.833, 61.444, 68.167, "", 1], ["bunny-move-2", 80.778, 28.5, 12.667, 21.0, "", 1], ["bunny-move-3", 57.333, 67.167, 2.778, 4.167, "", 1], ["bunny-move-4", 29.111, 72.333, 3.0, 4.167, "", 1], ["bunny-move-5", 37.111, 74.833, 2.778, 4.167, "", 1]],
  summer: [["summer", 0.0, 0.1, 100.0, 99.9, "", 0], ["summer-move-1", 50.0, 2.833, 17.778, 31.0, "", 1], ["summer-move-2", 11.556, 29.5, 72.111, 36.5, "", 1], ["summer-move-3", 69.222, 63.833, 7.556, 6.333, "", 1], ["summer-move-4", 58.0, 64.667, 4.889, 4.833, "", 1], ["summer-move-5", 24.556, 72.167, 6.0, 6.0, "", 1], ["summer-move-6", 16.333, 74.0, 5.111, 5.0, "", 1], ["summer-move-7", 42.556, 74.333, 5.333, 4.667, "", 1]],
  halloween: [["halloween", 0.0, 0.1, 100.0, 99.9, "", 0], ["halloween-bats", 51.556, 32.5, 33.889, 30.0, "", 1], ["halloween-lights-2", 1.2, 20.4, 97.867, 77.8, "gl n2", 0], ["halloween-lights-1", 2.0, 20.3, 95.933, 77.2, "gl n1", 0], ["halloween-pumpkin", 3.867, 32.1, 58.533, 63.2, "gl c1", 0], ["halloween-pumpkin-2", 4.0, 32.1, 44.0, 62.7, "gl c2", 0], ["halloween-spider", 21.667, 5.5, 64.667, 59.0, "", 1]],
}; /* the ghost is one sheet of cloth: CompanionSheet below */
/* the same from above. Files in images/costumes/top/ */
const COSTUME_TOP = {
  newyear: [["newyear-spots", 0.333, 0.0, 99.667, 95.333, "gl", 1], ["newyear", 11.667, 0.0, 68.067, 100.0, "", 0], ["newyear-left", 30.222, 38.556, 12.333, 44.0, "", 1], ["newyear-right", 57.111, 42.556, 12.556, 36.111, "", 1], ["newyear-ball", 38.667, 0.889, 22.444, 13.0, "", 1], ["newyear-lights-2", 10.2, 1.0, 79.5, 90.5, "gl n2", 0], ["newyear-lights-1", 10.2, 4.2, 79.9, 92.8, "gl n1", 0]],
  carnival: [["carnival", 0.0, 0.0, 100.0, 100.0, "", 0], ["carnival-hood", 34.5, 11.375, 28.75, 22.25, "", 1], ["carnival-roof", 28.375, 42.25, 41.875, 37.625, "", 1], ["carnival-tail", 29.5, 78.375, 39.5, 7.375, "", 1], ["carnival-blower", 36.25, 0.0, 12.625, 12.625, "", 1]],
  bunny: [["bunny", 0.0, 0.0, 100.0, 100.0, "", 0], ["bunny-hood", 30.375, 6.75, 39.0, 20.375, "", 1], ["bunny-roof", 31.75, 26.125, 34.75, 51.0, "", 1], ["bunny-tail", 42.625, 88.875, 14.25, 9.125, "", 1], ["bunny-ears", 29.5, 39.25, 33.75, 27.375, "", 1]],
  summer: [["summer", 0.0, 0.0, 100.0, 100.0, "", 0], ["summer-hood", 35.375, 11.75, 27.5, 23.625, "", 1], ["summer-roof", 33.5, 42.375, 33.0, 37.5, "", 1], ["summer-tail", 33.625, 78.5, 31.875, 11.75, "", 1]],
  halloween: [["halloween", 23.333, 11.533, 42.867, 79.2, "", 0], ["halloween-pumpkins", 23.467, 0.0, 39.467, 31.333, "", 0], ["halloween-lights-2", 6.4, 0.6, 87.2, 99.4, "gl n2", 0], ["halloween-lights-1", 7.0, 6.7, 86.0, 86.4, "gl n1", 0], ["halloween-candle-1", 29.7, 2.2, 37.5, 42.6, "gl c1", 0], ["halloween-candle-2", 29.6, 2.3, 36.7, 41.0, "gl c2", 0], ["halloween-bats", 20.889, 41.0, 53.778, 50.111, "", 1], ["halloween-spider", 29.778, 24.0, 38.889, 53.111, "", 1]],
  ghost: [["ghost", 17.889, 2.111, 65.556, 97.889, "", 1]],
};
const COSTUME_LIGHTS = { halloween: [["n1", 7, .5, 34, .05, 9000], ["n2", 19, .5, 38, .05, 11000], ["c1", 5, .32, 52, .12, 5200], ["c2", 41, 0, 60, .3, 6100]], newyear: [["n1", 7, .5, 34, .05, 9000], ["n2", 19, .5, 38, .05, 11000]] };
/* falling paper: its colours and its width / height; the paths are in <costume>-paper.json */
const COSTUME_PAPER = { newyear: { colours: ["233,189,88", "232,234,240", "246,227,180"], shape: 1.6 }, carnival: { colours: ["255,47,125", "255,196,0", "18,184,196", "255,106,31", "122,53,216", "53,179,74", "255,244,220"], shape: 1 } };
/* a light that wanders like a flame: slow drift, small shiver, a rare dip; the first and the last value are the same */
function costumeFlame(seed, low, steps, dip) {
  const out = []; let a = seed, x = .8, hold = 0; const r = () => (a = (a * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < steps; i++) { x += (.82 - x) * .35 + (r() - .5) * .34; if (r() < dip) hold = 2; out.push(Math.max(low, Math.min(1, x - (hold-- > 0 ? .3 : 0)))); }
  return [...out, out[0]].map((o) => ({ opacity: o.toFixed(3) }));
}
const costumeCalm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---- something is open: the costume stays on, with a hole where the open part is and where the closed part was, so what is open is always seen.
   The holes are cut from the car's own door pictures. Parts of the 750x500 picture: fl rl are the near doors, fr rr the far ones, as drawn (the car may be mirrored). */
const COSTUME_DOORS = { fl: ["front", "left"], rl: ["rear", "left"], fr: ["front", "right"], rr: ["rear", "right"] };
const COSTUME_GAP = [[195, 140], [250, 150], [330, 165], [398, 200], [330, 225], [200, 205]]; /* between the raised bonnet and the engine bay */
const COSTUME_BAND = ["summer", "carnival"]; /* glasses and mask have a strap along all the side windows: it goes as a whole */
const COSTUME_ROOF = ["summer-move-1", "carnival-move-1", "summer-roof", "bunny-roof", "carnival-roof"]; /* on the roof, nearer than the raised tailgate */
const COSTUME_TAIL = ["bunny-move-2", "bunny-tail"]; /* fixed on the tailgate */
const COSTUME_BONNET = ["newyear-ball", "halloween-pumpkins", "halloween-candle-1", "halloween-candle-2"]; /* seen from above: stands on the bonnet and goes while it is up */
const COSTUME_OVER = ["bunny-ears"]; /* seen from above: above everything that opens, never cut */
/* top: seen from above, where all four doors and windows are near and nothing is mirrored */
function costumeOpen(card, top) {
  const on = (k) => card._is("binary_sensor." + k, "on"), doors = Object.entries(COSTUME_DOORS), side = (s) => (top ? s : card._ms(s));
  /* the drawn glass glides to a new reading: open counts from the first moment to the end of the glide, and the end brings no update of its own */
  const raw = ([, [p, s]]) => card._winRaw(p, side(s)) > 0, drawn = ([, [p, s]]) => card._winPct(p, side(s)) > 0, down = doors.filter((d) => raw(d) || drawn(d)).map(([k]) => k);
  clearTimeout(card._cosGlide); if (doors.some((d) => drawn(d) && !raw(d))) card._cosGlide = setTimeout(() => { card._costumePart().update(); card._xmasPart().update(); }, 300);
  return { parts: [...doors.filter(([, [p, s]]) => on(`${p}_${side(s)}_door`)).map(([k]) => k), ...["hood", "trunk"].filter(on)],
    glass: top ? down : down.filter((k) => k === "fl" || k === "rl"), far: !top && down.some((k) => k === "fr" || k === "rr") }; /* far: a red window seen through the car */
}
const costumeCanvas = (h = 500) => { const c = document.createElement("canvas"); c.width = 750; c.height = h; return [c, c.getContext("2d")]; };
/* one mask as a decoded picture: everything stays except the holes. soft = how many pixels their edge fades, wider for light. */
async function costumeMask(cva, parts, glass, band, soft) {
  const load = async (n) => { const i = new Image(); i.src = cva.querySelector(`img[data-n="${n}"]`).dataset.src; await i.decode(); return i; };
  const draw = async (x, names, moves = [[0, 0]]) => { for (const i of await Promise.all(names.map(load))) for (const [dx, dy] of moves) for (let k = 0; k < 6; k++) x.drawImage(i, dx, dy, 750, 500); }; /* six times: glass is half transparent, its hole is not */
  const [holes, x] = costumeCanvas(), door = (k) => COSTUME_DOORS[k].join("_"), near = [...parts, ...glass].some((k) => k === "fl" || k === "rl");
  for (const k of parts) {
    if (k === "trunk") await draw(x, ["trunk_open"]);
    else if (k === "hood") { await draw(x, ["hood_open", "hood_closed"]); x.beginPath(); for (const p of COSTUME_GAP) x.lineTo(...p); x.fill(); }
    else if (k === "fl" || k === "rl") await draw(x, [`door_${door(k)}_open`, `door_${door(k)}_closed`, `window_${door(k)}_closed`, `window_${door(k)}_closed_door_open`]);
    else { /* a far door: only what stands out from behind the car */
      const [far, y] = costumeCanvas(); await draw(y, [`door_${door(k)}_open`, `window_${door(k)}_closed_door_open`]); y.globalCompositeOperation = "destination-out";
      await draw(y, ["base", "hood_closed", "window_front_left_closed", "door_front_left_closed"]); x.drawImage(far, 0, 0);
    }
  }
  if (band && near) await draw(x, ["window_front_left_closed", "window_rear_left_closed"], [[0, 0], [-5, 0], [5, 0], [0, -5], [0, 3]]);
  await draw(x, glass.map((k) => `window_${door(k)}_closed`));
  return costumeStencil(holes, soft);
}
/* from above: the open part and its closed place. The closed doors overlap nothing else, so no part needs an exception */
async function costumeTopMask(cvt, parts, glass, soft) {
  const [holes, x] = costumeCanvas(750), door = (k) => COSTUME_DOORS[k].join("_");
  const names = [...parts.flatMap((k) => (COSTUME_DOORS[k] ? [`door_${door(k)}_open`] : k === "hood" ? ["hood_open", "hood_closed"] : ["trunk_open"])), ...glass.filter((k) => !parts.includes(k)).map((k) => `window_${door(k)}_open`)];
  await Promise.all(names.map(async (n) => { const i = new Image(); i.src = cvt.querySelector(`img[data-n="${n}"]`).dataset.src; await i.decode(); for (let k = 0; k < 6; k++) x.drawImage(i, 0, 0, 750, 750); }));
  return costumeStencil(holes, soft);
}
async function costumeStencil(holes, soft) {
  const h = holes.height, [mask, m] = costumeCanvas(h); m.fillRect(0, 0, 750, h); m.globalCompositeOperation = "destination-out";
  if (soft) { m.shadowColor = "#000"; m.shadowBlur = soft * 2; m.shadowOffsetX = 2000; m.drawImage(holes, -2000, 0); } else m.drawImage(holes, 0, 0); /* a shadow, because Safari has no canvas blur */
  const url = mask.toDataURL("image/png"), i = new Image(); i.src = url; await i.decode(); return `url(${url})`; /* a mask that is not decoded yet would hide the picture */
}
const costumeMasks = new Map(); /* shared by every card: the shapes are the same for every colour */
function costumeMaskOf(card, p, glass, band, soft, top) {
  const name = [p, glass, band, soft, top ? "top" : ""].join("|");
  if (!costumeMasks.has(name)) { const m = top ? costumeTopMask(card._el.cvt, p, glass, soft) : costumeMask(card._el.cva, p, glass, band, soft); m.catch(() => costumeMasks.delete(name)); costumeMasks.set(name, m); }
  return costumeMasks.get(name);
}
/* cuts one costume box. items: [element, file name, x, y, width, height in % of the car's box]. Every picture has its own mask, because a mask on the box would end the blending of the lights. */
function costumeCut(card, box, id, items, top = false) {
  const { parts, glass } = costumeOpen(card, top), any = parts.length + glass.length > 0, key = any ? [parts, glass].join("|") : "";
  if (box._cut === key + items.length) return; box._cut = key + items.length;
  const now = box._cut, mine = () => box._cut === now, set = (el, v) => { el.style.webkitMask = v; el.style.mask = v; };
  if (!any) { box.classList.remove("open"); for (const [el] of items) { set(el, ""); el.style.visibility = ""; } return; }
  const band = COSTUME_BAND.includes(id), late = setTimeout(() => { if (mine()) box.classList.add("open"); }, 300); /* a slow or missing picture: without the costume until the holes are there */
  Promise.all(items.map(([el, file]) => {
    const over = COSTUME_OVER.includes(file), p = over ? [] : COSTUME_ROOF.includes(file) ? parts.filter((k) => k !== "trunk") : parts, soft = el.classList.contains("gl") ? 5 : .7;
    return costumeMaskOf(card, p, over ? [] : glass, band, soft, top);
  })).then((masks) => {
    clearTimeout(late); if (!mine()) return; box.classList.remove("open");
    items.forEach(([el, file, x, y, w, h], i) => { el.style.visibility = (COSTUME_TAIL.includes(file) && parts.includes("trunk")) || (COSTUME_BONNET.includes(file) && parts.includes("hood")) ? "hidden" : ""; const at = (a, b) => (b >= 100 ? 0 : 100 * a / (100 - b)) + "%"; set(el, `${masks[i]} ${at(x, w)} ${at(y, h)} / ${1e4 / w}% ${1e4 / h}% no-repeat`); });
  }).catch(() => { clearTimeout(late); if (mine()) box.classList.add("open"); });
}

/* ---- the ghost: a sheet over the whole car, simulated as cloth. It lifts off what opens and falls back when that is closed.
   Poses: "" covers everything; "side", "front" and "rear" are lifted for the near doors and windows, the bonnet and the tailgate, "side-front" and so on for more than one.
   Pictures: ghost-<pose>-still.webp for every pose ("move" when it covers everything) and a moving ghost-<pose>.webp for the first four. ghost-<pose>-lift.bin holds the lift as WebP frames, played backwards to come down:
   a 32-bit count, the size of each frame, then the frames. From one lifted pose to another the pictures fade.
   The car draws a part as open only when the sheet is out of its way (hides), so nothing sticks through the cloth; the texts and tiles of the card never wait. */
const SHEET_LIFTS = ["side", "front", "rear"], SHEET_FPS = 16, SHEET_FREE = 32, SHEET_LATE = 4000; /* frames per second; the frame where the sheet has come to rest off the part; ms until a sheet that does not come is taken off */
class CompanionSheet {
  constructor(card, box, folder) {
    this.card = card; this.box = box; this.folder = folder; this.calm = costumeCalm(); this.dead = false; this.busy = false; this.lifts = {}; this.off = "";
    this.at = null; this.up = []; /* the pose of the picture, and the parts the sheet is lifted from; null while it loads */
  }
  want() { const { parts, glass, far } = costumeOpen(this.card), near = glass.length || far || parts.includes("fl") || parts.includes("rl"); return SHEET_LIFTS.filter((k) => (k === "side" ? near : parts.includes(k === "front" ? "hood" : "trunk"))).join("-"); }
  /* part: side, front or rear. Is it still under the sheet? */
  hides(part) { return !this.dead && this.at !== null && !this.box.classList.contains("open") && !this.up.includes(part); }
  file(pose, end) { return layerAsset(`${this.folder}ghost-${pose || "move"}${end}`); }
  async start() { const pose = this.want(); await this.show(pose); this.at = pose; this.free(pose); this.sync(); if (!this.calm) this.fetchLifts(); }
  /* the car's own pictures again: a part is free, or covered */
  free(pose) { this.up = pose ? pose.split("-") : []; const c = this.card; if (c._cvL) c._cvImgs?.forEach((im, i) => c._layerOn(im, c._cvL[i])); this.cut(); }
  /* the hole for what is drawn open in front of the sheet; it closes only after the open part has faded. The raised tailgate stands behind the sheet on the roof: no hole */
  cut() {
    const free = (k) => k === "fr" || k === "rr" || !this.hides(k === "hood" ? "front" : "side"), parts = costumeOpen(this.card).parts.filter((k) => k !== "trunk" && free(k)), key = parts.join();
    if (key === this.off) return; const fewer = key.length < this.off.length; this.off = key; const mine = () => !this.dead && this.off === key, set = (v) => { this.box.style.webkitMask = v; this.box.style.mask = v; };
    if (!key) setTimeout(() => { if (mine()) set(""); }, 350);
    else costumeMaskOf(this.card, parts, [], false, .7).then((m) => setTimeout(() => { if (mine()) set(`${m} 0 0 / 100% 100% no-repeat`); }, fewer ? 350 : 0)).catch(() => {});
  }
  sync() {
    if (this.dead || this.at === null) return; this.cut(); if (this.busy) return; if (this.want() === this.at) { this.box.classList.remove("open"); return; }
    this.busy = true; this.go().catch(() => this.box.classList.add("open")).finally(() => { this.busy = false; if (!this.dead) this.free(this.at); });
  }
  async go() {
    for (let to; !this.dead && (to = this.want()) !== this.at;) {
      const late = setTimeout(() => { this.box.classList.add("open"); this.free(this.at); }, SHEET_LATE), here = () => { clearTimeout(late); this.box.classList.remove("open"); };
      const one = this.at === "" ? to : to === "" ? this.at : "", lift = !this.calm && SHEET_LIFTS.includes(one) && await this.lifts[one]?.catch(() => null);
      try {
        if (lift) { here(); to = await this.play(one, lift, to !== ""); if (this.dead) return; }
        else if (this.up.some((k) => !to.split("-").includes(k))) this.free(this.up.filter((k) => to.split("-").includes(k)).join("-")); /* what closed is covered at once, what opened when the picture is there */
        await this.show(to, here); this.at = to; this.free(to);
      } finally { clearTimeout(late); }
    }
  }
  /* the picture of a pose: it fades in over the old one; the moving one takes its place when it is here */
  async show(pose, here) {
    const im = new Image(), old = [...this.box.children], moves = !this.calm && (!pose || SHEET_LIFTS.includes(pose)), fade = (el, to) => el.animate([{ opacity: 1 - to }, { opacity: to }], { duration: old.some((e) => e.tagName === "CANVAS") ? 450 : 250, fill: "forwards" }).finished.catch(() => {});
    im.alt = ""; im.decoding = "async"; im.draggable = false; im.style.cssText = "left:0;top:0;width:100%;height:100%"; im.src = this.file(pose, "-still.webp");
    await im.decode(); if (this.dead) return; here?.(); this.box.append(im);
    if (old.length) { await fade(im, 1); if (this.at !== null && !old.some((e) => e.tagName === "CANVAS")) await Promise.all(old.map((e) => fade(e, 0))); old.forEach((e) => e.remove()); }
    if (moves && !this.dead) { const full = new Image(), src = this.file(pose, ".webp"); full.onload = () => { if (!this.dead && im.isConnected) im.src = src; }; full.src = src; }
  }
  /* the lifts are fetched one after the other once the ghost is on, so the first door finds them ready */
  fetchLifts() {
    let last = Promise.resolve();
    for (const k of SHEET_LIFTS) {
      last = this.lifts[k] = last.catch(() => {}).then(async () => {
        if (this.dead) return null; const r = await fetch(this.file(k, "-lift.bin")); if (!r.ok) throw new Error(k);
        const b = await r.arrayBuffer(), v = new DataView(b), n = v.getUint32(0, true); let at = 4 + 4 * n;
        return Array.from({ length: n }, (_, i) => { const size = v.getUint32(4 + 4 * i, true); at += size; return new Blob([b.slice(at - size, at)], { type: "image/webp" }); });
      });
      last.catch(() => {});
    }
  }
  /* plays a lift, up or down, and turns round when the door does. Returns the pose where it ended. Only the next few frames are kept decoded. */
  async play(pose, frames, up) {
    const last = frames.length - 1, c = document.createElement("canvas"), x = c.getContext("2d"), bits = new Map(), old = [...this.box.children]; c.width = 900; c.height = 600;
    const need = (i) => { if (i < 0 || i > last) return null; if (!bits.has(i)) { const b = createImageBitmap(frames[i]); b.catch(() => {}); bits.set(i, b); } return bits.get(i); }, drop = (i) => { bits.get(i)?.then((b) => b.close()).catch(() => {}); bits.delete(i); };
    const tick = () => new Promise((done) => requestAnimationFrame(done));
    let i = up ? 0 : last, due = 0;
    if (!up) { this.free(""); await new Promise((done) => setTimeout(done, 300)); } /* the part closes first */
    try {
      for (;;) {
        for (let k = 1; k < 6; k++) need(i + (up ? k : -k));
        const b = await need(i); if (this.dead) return ""; let t = await tick(); while (t < due - 4) t = await tick();
        if (this.dead) return ""; x.clearRect(0, 0, 900, 600); x.drawImage(b, 0, 0); due = Math.max(due, t - 100) + 1000 / SHEET_FPS;
        if (!c.parentNode) { this.box.append(c); c.animate([{ opacity: 0 }, { opacity: 1 }], 200).finished.then(() => old.forEach((e) => e.remove()), () => {}); }
        for (const k of [...bits.keys()]) if (k !== i && (up ? k < i || k > i + 6 : k > i || k < i - 6)) drop(k);
        const want = this.want().split("-").includes(pose); if (want !== up) { up = want; if (!up) this.free(""); }
        if (up && i >= SHEET_FREE && !this.up.length) this.free(pose);
        if (up ? i >= last : i <= 0) return up ? pose : "";
        i += up ? 1 : -1;
      }
    } finally { for (const k of [...bits.keys()]) drop(k); }
  }
  destroy() { this.dead = true; }
}

/* the ghost from above. Something is about to open: first the sheet rises towards the eye and is gone, only then the car draws the open part; when all is closed again it comes down */
class CompanionSheetTop {
  constructor(card, box) { this.card = card; this.box = box; this.dead = false; this.busy = false; this.calm = costumeCalm(); this.up = this.want(); if (this.up) this.move(true, 0); this.draw(); }
  want() { const { parts, glass } = costumeOpen(this.card, true); return parts.length + glass.length > 0; }
  hides() { return !this.dead && !this.up; }
  /* the car's own pictures again: free, or covered */
  draw() { const c = this.card; if (c._cvtL) c._cvtImgs?.forEach((im, i) => c._layerOn(im, c._cvtL[i])); }
  move(up, ms = this.calm ? 0 : 1400) {
    const steps = [{ opacity: 1, transform: "none", offset: 0 }, { opacity: 1, transform: "scale(1.06)", offset: .6 }, { opacity: 0, transform: "scale(1.2)", offset: 1 }];
    return this.box.animate(up ? steps : steps.map((s) => ({ ...s, offset: 1 - s.offset })).reverse(), { duration: ms, easing: up ? "ease-in" : "ease-out", fill: "forwards" }).finished.catch(() => {});
  }
  sync() {
    if (this.dead || this.busy || this.want() === this.up) return; this.busy = true;
    this.go(!this.up).finally(() => { this.busy = false; this.sync(); }); /* it may have changed on the way */
  }
  async go(up) {
    if (up) { await this.move(true); if (this.dead) return; this.up = true; this.draw(); return; }
    this.up = false; this.draw(); if (!this.calm) await new Promise((done) => setTimeout(done, 300)); /* the part closes first */
    if (!this.dead) await this.move(false);
  }
  free() { this.draw(); }
  destroy() { this.dead = true; }
}

class CompanionCostumes {
  constructor(card) { this.card = card; this.id = ""; this.top = false; this.box = null; this.tron = null; this.sheet = null; this.snow = null; this.gen = 0; this.failed = ""; }
  now() { return costumeNow(this.card._c?.car_costume, this.card._hass); }
  /* "side" or "top": the view of the car that is on the screen; "" on photos, the charging scene and the map */
  place() {
    const c = this.card, el = c._el, v = el?.hero.dataset;
    return !v || v.style !== "carview" || c._heroMap || el.hero.classList.contains("chgscene") ? "" : c._heroView() === "top" ? "top" : "side";
  }
  offered() { return this.place() === "side"; }
  host() { return this.card._el[this.top ? "cvt" : "cva"]; }
  folder() { return `${this.card._layerBase()}costumes/${this.top ? "top/" : ""}`; }
  update() {
    const c = this.card, el = c._el; if (!el || !c._c || !c.isConnected) return;
    const now = this.now(), place = this.place(), top = place === "top", has = top ? now === "xmas" || now === "tron" || COSTUME_TOP[now] : now === "tron" || now === "ghost" || COSTUME_LAYERS[now];
    if (this.failed && this.failed !== now + place) this.failed = "";
    const id = place && !this.failed && has ? now : "";
    if (id !== this.id || top !== this.top) { this.clear(); this.top = top; this.scene(); }
    if (el.hero.dataset.costume !== id) el.hero.dataset.costume = id; /* a white costume needs a stronger shade behind the text */
    if (!id) return;
    this.id = id;
    /* the car's layers are rebuilt when its colour or wheels change, so the costume is put back after them */
    if (!this.box) this.dress(id); else if (this.box.parentNode !== this.host()) { this.host().append(this.box); this.tron?.kick(); }
    /* the red of an open far window is drawn over the car: the costume goes under it, except the ghost's sheet */
    const red = !top && id !== "ghost" && costumeOpen(c).far ? el.cva.querySelector('img[data-n="window_front_left_closed"] ~ img[data-n="window_front_right_alert"]') : null;
    if (red ? red.previousElementSibling !== this.box : this.under) { if (red) red.before(this.box); else this.host().append(this.box); this.under = !!red; }
    if (this.sheet) this.sheet.sync(); else this.cut();
    if (this.tron) this.tron.color = c._c.car_color;
  }
  layers() { return (this.top ? COSTUME_TOP : COSTUME_LAYERS)[this.id]; }
  cut() {
    const items = this.id === "tron" ? (this.tron ? [[this.tron.canvas, "tron", 0, 0, 100, 100]] : []) : this.id === "xmas" ? this.snow?.items || [] : [...this.box.querySelectorAll("img")].map((im, i) => { const [file, ...at] = this.layers()[i]; return [im, file, ...at.slice(0, 4)]; });
    costumeCut(this.card, this.box, this.id, items, this.top);
  }
  /* Christmas from above also changes the ground under the car; called when the card has drawn it again */
  scene() { if (this.snow) this.snow.ground(); }
  /* The still pictures come first and appear together; the moving ones replace them when they are here. A missing file leaves the car without a costume. */
  dress(id) {
    const box = this.box = document.createElement("div"), gen = ++this.gen, mine = () => gen === this.gen, calm = costumeCalm();
    box.className = "cos wait"; box.dataset.cos = id; box.setAttribute("aria-hidden", "true"); this.host().append(box);
    const fail = () => { if (mine()) { this.failed = id + this.place(); this.clear(); this.card._el.hero.dataset.costume = ""; } };
    if (id === "tron") {
      companionTronData(layerAsset(`${this.folder()}tron.json`)).then((data) => { if (!mine()) return null; this.tron = new CompanionTron(data, () => fail(), { top: this.top }); this.tron.color = this.card._c.car_color; box.append(this.tron.canvas); this.cut(); return this.tron.start(); })
        .then(() => { if (mine()) box.classList.remove("wait"); }).catch(fail);
      return;
    }
    if (id === "xmas") { const snow = this.snow = new CompanionXmasTop(this.card, box, this.folder()); snow.start().then(() => { if (!mine()) return; this.cut(); box.classList.remove("wait"); }).catch(fail); return; }
    if (id === "ghost" && !this.top) { this.sheet = new CompanionSheet(this.card, box, this.folder()); this.sheet.start().then(() => { if (mine()) box.classList.remove("wait"); }).catch(fail); return; }
    if (id === "ghost") this.sheet = new CompanionSheetTop(this.card, box);
    const pictures = this.layers().map(([file, x, y, w, h, kind, moves]) => {
      const im = new Image(); im.alt = ""; im.decoding = "async"; im.draggable = false; im.className = kind; im.style.cssText = `left:${x}%;top:${y}%;width:${w}%;height:${h}%`;
      im.src = layerAsset(`${this.folder()}${file}${moves ? "-still" : ""}.webp`); box.append(im); return [im, file, moves];
    });
    Promise.all(pictures.map(([im]) => im.decode())).then(() => {
      if (!mine()) return; box.classList.remove("wait"); if (calm) return;
      for (const [kind, ...f] of COSTUME_LIGHTS[id] || []) box.querySelector("." + kind)?.animate(costumeFlame(...f.slice(0, 4)), { duration: f[4], iterations: Infinity });
      if (COSTUME_PAPER[id]) this.paper(id, box, mine);
      for (const [im, file, moves] of pictures) if (moves) { const full = new Image(), src = layerAsset(`${this.folder()}${file}.webp`); full.onload = () => { if (mine()) im.src = src; }; full.src = src; }
    }).catch(fail);
  }
  /* the falling paper of New Year and the confetti of carnival: simulated paths, [x %, y %, tilt, size from above] at equal steps, moved in parts of the piece's own size so any card width fits */
  paper(id, box, mine) {
    const { colours, shape } = COSTUME_PAPER[id], tall = this.top ? 100 : 200 / 3;
    fetch(layerAsset(`${this.folder()}${id}-paper.json`)).then((r) => r.json()).then((pieces) => {
      if (!mine()) return;
      for (const p of pieces) {
        const e = document.createElement("i"), n = p.k.length; e.style.cssText = `width:${p.s}%;background:rgb(${colours[p.c]})`; e.className = shape === 1 ? "dot" : ""; box.append(e);
        e.animate(p.k.map(([x, y, a, size = 1], j) => ({ transform: `translate(${(x / p.s * 100).toFixed(1)}%,${(y / p.s * shape * tall).toFixed(1)}%)${size === 1 ? "" : ` scale(${size})`} rotate(${p.z}deg) rotateX(${a}deg)`, opacity: this.top && j < 2 ? j / 2 : j > n - 5 ? (n - 1 - j) / 5 : 1, offset: j / (n - 1) * p.t / 8 }))
          .concat({ transform: "none", opacity: 0, offset: 1 }), { duration: 8000, iterations: Infinity, delay: -p.d * 1000 });
      }
    }).catch(() => {}); /* the costume is complete without it */
  }
  clear() { this.gen++; this.id = ""; const snow = this.snow; this.snow = null; snow?.destroy(); this.tron?.destroy(); this.tron = null; const sheet = this.sheet; this.sheet = null; if (sheet) { sheet.destroy(); sheet.free(""); } this.box?.remove(); this.box = null; }
  /* near doors: side; bonnet: front; tailgate: rear. True while the ghost's sheet still lies over it */
  hides(part) { return !!this.sheet?.hides(part); }
}
DeepalS05Card.prototype._costumePart = function () { return this._costumes || (this._costumes = new CompanionCostumes(this)); };
registerCardComponent({ id: "costumes", update: (card) => { if (card._c && card._el) card._costumePart().update(); }, mount: (card) => { if (card._built && card._c && card._el) card._costumePart().update(); }, destroy: (card) => card._costumes?.clear() });
