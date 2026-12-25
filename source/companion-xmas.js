/* Xmas mode: a temporary holiday look of the 3/4 Car View (1 December - 7 January). A small button on the image turns it on and off and the choice stays on
   this device. It draws snow and lights only: it reads the lock and the doors like the scene does, and never sends a command.
   All positions are in the picture's own pixels (1320x1503, three for each point of a 440 px wide card); the car's frame in them is XMAS_CAR. */
const XMAS_W = 1320, XMAS_H = 1503, XMAS_CAR = { x: -66.06, y: 588.87, w: 1425.6, h: 950.4 };
const XMAS_LAMP_BOX = [0, 600, 1320, 480], XMAS_CAR_BOX = [130, 790, 1100, 480], XMAS_STAR = [1232, 682];
/* the lamps of the picture: x, y, 1 = on the building (calmer), then the colour that shows the lamp switched off */
const XMAS_SCENE = [[1169,951,0,109,89,62],[1294,951,0,109,89,62],[1224,885,0,43,31,17],[1239,885,0,43,31,17],[1220,802,0,89,67,43],[1243,802,0,89,67,43],[1228,983,0,90,65,42],[1152,1000,0,103,84,62],[1311,1000,0,103,84,62],[1221,854,0,100,89,81],[1242,854,0,100,89,81],[1158,920,0,94,77,62],[1305,920,0,94,77,62],[1181,957,0,79,61,36],[1282,957,0,79,61,36],[1214,782,0,94,76,53],[1249,782,0,94,76,53],[1172,885,0,89,72,55],[1291,885,0,89,72,55],[1172,1001,0,79,59,39],[1291,1001,0,79,59,39],[1205,979,0,98,77,59],[1258,979,0,98,77,59],[1195,830,0,103,87,72],[1268,830,0,103,87,72],[1179,854,0,86,69,56],[1284,854,0,86,69,56],[1205,938,0,54,41,25],[1258,938,0,54,41,25],[1197,1046,0,80,67,58],[1265,1046,0,83,68,58],[1225,931,0,63,47,29],[1238,931,0,63,47,29],[1159,964,0,76,58,37],[1304,964,0,76,58,37],[1222,915,0,64,47,30],[1241,915,0,64,47,30],[1146,844,0,76,63,53],[1317,844,0,73,61,50],[1278,1046,0,71,62,56],[1184,1047,0,74,64,59],[61,791,1,85,69,53],[162,892,1,84,73,62],[110,844,1,84,75,65],[79,807,1,69,54,41],[1068,873,1,104,82,77],[252,822,1,93,82,72],[80,792,1,79,64,54],[93,804,1,90,70,56],[19,808,1,67,53,40],[228,935,1,90,76,66],[59,885,1,92,69,47],[12,883,1,120,91,63],[45,955,1,106,79,53],[73,885,1,111,83,55],[1092,892,1,96,83,75],[35,941,1,94,72,46],[29,872,1,115,89,61],[16,958,1,64,40,16],[48,874,1,107,83,60],[239,825,1,88,78,68],[139,948,1,85,61,45],[450,858,1,88,83,80],[25,928,1,78,59,32],[9,864,1,85,65,47],[34,807,1,69,56,46],[39,885,1,101,77,54],[232,891,1,100,82,72],[98,937,1,117,85,55],[11,937,1,83,64,44],[50,899,1,105,77,54],[44,980,0,91,66,34],[45,955,0,107,80,54],[37,963,0,76,51,24],[35,941,0,93,70,44],[16,958,0,64,40,17],[25,928,0,78,59,32],[15,946,0,85,58,32],[33,978,0,79,59,35],[54,1003,0,70,49,27],[10,1005,0,61,43,22],[21,1013,0,80,58,36],[50,899,0,106,78,55],[55,985,0,96,67,44]];
const XMAS_WREATH = [[280,1188,78,58,29],[278,1160,88,72,40],[213,1167,68,59,31],[253,1198,86,69,35],[305,1096,84,32,26],[272,1109,86,71,36],[206,1109,69,57,31],[281,1116,81,71,40],[197,1125,80,70,45],[292,1158,81,55,33],[235,1192,79,54,45],[278,1129,72,48,32],[203,1150,74,47,33],[266,1184,77,42,25]];
/* the cable on the car, from the left headlamp over the wing and the roof line to the tail */
const XMAS_CABLE = [[103,713],[150,729],[205,737],[262,734],[312,725],[352,716],[392,701],[440,687],[474,672],[491,646],[508,613],[526,587],[549,568],[585,558],[628,555],[668,560],[698,572],[722,590],[745,602],[772,615]];
const XMAS_COLOURS = { w: [255,196,104], r: [255,52,44], g: [52,226,104], b: [72,142,255] };
const XMAS_KEY = "deepal-companion-xmas";
const XMAS_FRAME = 33; /* about 30 pictures a second */
/* 1 December to 7 January, in the day of Home Assistant (YYYY-MM-DD) */
const xmasSeason = (day) => { const d = String(day || "").slice(5); return d >= "12-01" || (d !== "" && d <= "01-07"); };
const xmasClamp = (v) => Math.min(1, Math.max(0, v)), xmasEase = (v) => { v = xmasClamp(v); return v * v * (3 - 2 * v); };
const xmasRandom = (s) => () => ((s = Math.imul(s ^ s >>> 15, 1 | s) + 0x6D2B79F5 | 0, ((s ^ s >>> 14) >>> 0) / 4294967296));
/* four programs, like a real light controller. Every lamp fades in about a second: at most one flash in two seconds, far below three a second. */
const XMAS_TURN = Math.PI * 2, XMAS_LENGTH = [13, 8, 10, 9];
const XMAS_PROGRAMS = [
  (b, t) => .06 + .94 * xmasEase((.5 + .5 * Math.sin(t * b.v * XMAS_TURN + b.p)) * 1.9 - .25),
  (b, t) => .05 + .95 * xmasEase(.5 + (b.i % 2 ? 1 : -1) * Math.sin(t * XMAS_TURN * .32) * 1.1),
  (b, t) => .08 + .92 * Math.pow(.5 + .5 * Math.cos(b.i * .62 - t * 3), 1.6),
  (b, t) => { const n = ["r", "g", "w", "b"].indexOf(b.c), s = ((t * .42 - n / 4) % 1 + 1) % 1; return .1 + .9 * xmasEase(1.5 - Math.abs(s - .5) * 5); },
];
function xmasLight(b, t) {
  let u = t % XMAS_LENGTH.reduce((a, c) => a + c, 0), i = 0;
  while (u > XMAS_LENGTH[i]) u -= XMAS_LENGTH[i++];
  const a = XMAS_PROGRAMS[i](b, t), m = xmasClamp((u - XMAS_LENGTH[i] + 1.6) / 1.6);
  return m ? a + (XMAS_PROGRAMS[(i + 1) % 4](b, t) - a) * xmasEase(m) : a;
}
/* the bulbs hang from the cable at equal distances */
function xmasString() {
  const wire = [], bulbs = [], rnd = xmasRandom(9), order = ["r", "w", "g", "w", "b", "w"]; let left = 6;
  for (let i = 0; i < XMAS_CABLE.length - 1; i++) {
    const [ax, ay] = XMAS_CABLE[i], [bx, by] = XMAS_CABLE[i + 1], L = Math.hypot(bx - ax, by - ay);
    for (let d = 0; d < L; d++) {
      const t = d / L, x = (ax + (bx - ax) * t) * 1.5, y = (ay + (by - ay) * t + Math.sin(Math.PI * t) * L * .075) * 1.5;
      wire.push([x, y]);
      if (--left < 0) { left = 14.5; const n = bulbs.length; bulbs.push({ x, y, c: order[n % 6], a: (rnd() - .5) * .9, p: rnd() * XMAS_TURN, v: .2 + rnd() * .22, i: n, s: .5 + rnd() * .06 }); }
    }
  }
  return { wire, bulbs };
}
const xmasCanvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
/* pictures of one lamp, one glow and three kinds of flakes, painted once and shared by every card */
let xmasSprites = null;
function xmasArt() {
  if (xmasSprites) return xmasSprites;
  const spot = (n, stops) => { const c = xmasCanvas(n, n), g = c.getContext("2d"), q = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2); for (const [o, s] of stops) q.addColorStop(o, s); g.fillStyle = q; g.fillRect(0, 0, n, n); return c; };
  const glow = {}, glass = {};
  for (const [k, c] of Object.entries(XMAS_COLOURS)) {
    glow[k] = spot(128, [[0, `rgba(${c},.95)`], [.07, `rgba(${c},.62)`], [.2, `rgba(${c},.24)`], [.5, `rgba(${c},.06)`], [1, `rgba(${c},0)`]]);
    glass[k] = [0, 1].map((on) => {
      const g = xmasCanvas(36, 48), q = g.getContext("2d"); q.translate(18, 8); q.fillStyle = "rgb(13,23,18)"; q.fillRect(-4.5, -5, 9, 8);
      const f = q.createRadialGradient(-2, 14, 1, 0, 16, 17);
      if (on) { f.addColorStop(0, "rgb(255,254,246)"); f.addColorStop(.4, `rgb(${c.map((v) => Math.min(255, v + 70))})`); f.addColorStop(1, `rgb(${c})`); }
      else { f.addColorStop(0, `rgb(${c.map((v) => v * .62 + 30 | 0)})`); f.addColorStop(1, `rgb(${c.map((v) => v * .34 | 0)})`); }
      q.fillStyle = f; q.beginPath(); q.moveTo(-4.5, 2); q.bezierCurveTo(-11, 10, -9, 22, 0, 32); q.bezierCurveTo(9, 22, 11, 10, 4.5, 2); q.fill();
      if (!on) { q.fillStyle = "rgba(255,255,255,.4)"; q.beginPath(); q.ellipse(-3.5, 11, 1.5, 4, .3, 0, XMAS_TURN); q.fill(); }
      return g;
    });
  }
  const flakes = [spot(48, [[0, "rgba(255,255,255,1)"], [.4, "rgba(246,249,255,.75)"], [1, "rgba(236,243,255,0)"]]), spot(96, [[0, "rgba(255,255,255,.62)"], [.55, "rgba(244,248,255,.42)"], [.82, "rgba(240,246,255,.2)"], [1, "rgba(236,243,255,0)"]])];
  { const c = xmasCanvas(48, 48), g = c.getContext("2d"), r = xmasRandom(12); for (let i = 0; i < 9; i++) { const a = r() * XMAS_TURN, d = r() * 11, s = 9 + r() * 9; g.globalAlpha = .55; g.drawImage(flakes[0], 24 + Math.cos(a) * d - s, 24 + Math.sin(a) * d - s, s * 2, s * 2); } flakes.push(c); }
  return (xmasSprites = { glow, glass, flakes, soft: spot(64, [[0, "rgba(0,0,0,1)"], [.55, "rgba(0,0,0,.9)"], [1, "rgba(0,0,0,0)"]]) });
}
/* flakes at three depths: count, seed, smallest, largest, speed, strength, sprite, how much the wind moves them. Sizes are points of a 440 px wide card. */
const XMAS_FAR = [[120, 3, .7, 1.5, 27, .6, 0, .35], [60, 5, 1.2, 2.4, 44, .75, 0, .6]], XMAS_NEAR = [[62, 8, 1.7, 3.6, 66, .92, 2, 1], [9, 31, 7, 13, 112, .34, 1, 1.9]];
const xmasFlakes = (sets) => sets.flatMap(([n, seed, lo, hi, v, a, sprite, wind]) => { const r = xmasRandom(seed); return Array.from({ length: n }, () => { const z = r(); return { x: r(), y: r(), s: lo + (hi - lo) * z * z, v: v * (.75 + r() * .5), a: a * (.55 + r() * .45), w: 5 + r() * 16, p: r() * XMAS_TURN, q: .35 + r() * .8, sprite, wind }; }); });

class CompanionXmas {
  constructor(card) {
    this.card = card; this.images = null; this.ready = false; this.failed = false; this.raf = 0; this.timer = 0; this.last = 0; this.gen = 0;
    this.since = -99; /* seconds since it was switched on; a page that opens with the mode on shows the finished picture at once */
    this.on = lsRead(XMAS_KEY) === true; this.shown = false;
    this.string = xmasString(); this.far = xmasFlakes(XMAS_FAR); this.near = xmasFlakes(XMAS_NEAR);
    this.lamps = XMAS_SCENE.map(([x, y, g, ...off], i) => ({ x, y, g, off, p: (i * 2.399) % XMAS_TURN, v: .16 + (i * 37 % 17) / 60, q: (i * 13 % 10) / 10 }));
    this.wreath = XMAS_WREATH.map(([x, y, ...off], i) => ({ x, y, g: 0, off, p: (i * 2.4) % XMAS_TURN, v: .2 + (i % 5) * .05, q: 1 }));
  }
  /* The button is there in the season, on the 3/4 view of the car: not on photos, the top view, the charging scene or the map. */
  offered() {
    const c = this.card, el = c._el, v = el?.hero.dataset;
    return !!v && v.style === "carview" && !c._heroMap && c._heroView() !== "top" && !el.hero.classList.contains("chgscene") && xmasSeason(haDayIso(Date.now(), c._hass));
  }
  active() { return this.on && this.ready && this.offered(); }
  still() { return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches; }
  /* the winter picture replaces the time-of-day photo only when every file is there, so a slow or missing file never leaves an empty scene */
  load() {
    if (this.images || this.failed) return;
    const base = this.card._layerBase() + "xmas/", gen = ++this.gen;
    const get = (n) => { const i = new Image(); i.decoding = "async"; i.src = layerAsset(`${base}${n}.webp`); return i.decode().then(() => i); };
    this.images = {};
    Promise.all(["scene", "snow", "wreath"].map(get)).then(([scene, snow, wreath]) => {
      if (gen !== this.gen) return;
      this.images = { scene, snow, wreath }; this.ready = true;
      if (this.card.isConnected) this.update();
    }).catch(() => { if (gen !== this.gen) return; this.images = null; this.failed = true; if (this.card.isConnected) this.update(); });
  }
  toggle() {
    this.on = !this.on; this.failed = false; lsWrite(XMAS_KEY, this.on ? true : null);
    this.since = this.on && !this.still() ? 0 : -99; this.drawnCar = "";
    this.update();
  }
  sky() { return `<img class="xms" src="${esc(this.images.scene.src)}" alt="" draggable="false"><canvas class="xml" width="880" height="320"></canvas>${skyRing("night")}<canvas class="xmf"></canvas>`; }
  button(offered) {
    const el = this.card._el; let b = el.hero.querySelector(":scope>.xmb");
    if (!offered) { b?.remove(); return; }
    if (!b) {
      b = document.createElement("button"); b.type = "button"; b.className = "xmb";
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="t" d="M12 3.2 16.4 9h-2.1l3.9 5h-2.4l4 5.2H4.2l4-5.2H5.8l3.9-5H7.6zM10.8 19.2h2.4V22h-2.4z"/><path class="o" d="m12 .9.9 1.7 1.9.3-1.4 1.3.4 1.9-1.8-.9-1.8.9.4-1.9L9.2 2.9l1.9-.3z"/><circle class="o r" cx="10.2" cy="11.6" r="1.15"/><circle class="o" cx="13.6" cy="13.5" r="1.15"/><circle class="o" cx="8.9" cy="16.9" r="1.15"/><circle class="o r" cx="14.8" cy="17.2" r="1.15"/></svg>`;
      b.addEventListener("click", (e) => { e.stopPropagation(); this.toggle(); });
      el.hero.append(b);
    }
    const label = T("Xmas mode"), pressed = String(this.on);
    if (b.getAttribute("aria-label") !== label) { b.setAttribute("aria-label", label); b.title = label; }
    if (b.getAttribute("aria-pressed") !== pressed) b.setAttribute("aria-pressed", pressed);
    /* open doors show their own icons in this corner, and "More" stands next to the gear: then the button moves one row up */
    b.classList.toggle("solo", !!el.foot.hidden);
    b.classList.toggle("up", (!el.tells.hidden && !!el.tells.childElementCount) || !!el.hero.querySelector(":scope>.himore"));
  }
  update() {
    const c = this.card, el = c._el; if (!el || !c._c || !c.isConnected) return;
    const offered = this.offered(); this.button(offered);
    if (offered && this.on) this.load();
    const active = this.active();
    if (active !== this.shown) { this.shown = active; c._skySet(el.hero.dataset.style === "carview" && !el.hero.classList.contains("chgscene")); }
    if (!active) { this.clear(); return; }
    /* on the car: the car's layers are rebuilt when its colour or wheels change, so this layer is put back after them */
    if (!this.deco || this.deco.parentNode !== el.cva) {
      this.deco?.remove(); this.deco = document.createElement("div"); this.deco.className = "xmc"; this.deco.setAttribute("aria-hidden", "true");
      this.deco.innerHTML = `<canvas width="1100" height="480"></canvas><canvas width="1100" height="480"></canvas>`; this.drawnCar = "";
      el.cva.append(this.deco);
    }
    if (!this.front || this.front.parentNode !== el.hero) { this.front?.remove(); this.front = document.createElement("canvas"); this.front.className = "xmf xmn"; this.front.setAttribute("aria-hidden", "true"); el.bayover.after(this.front); }
    /* a cable and snow drawn on closed doors would float in the air when one is open */
    const open = ["front_left_door", "front_right_door", "rear_left_door", "rear_right_door", "hood", "trunk"].some((k) => c._is("binary_sensor." + k, "on"));
    this.deco.classList.toggle("open", open);
    this.kick();
  }
  clear() { cancelAnimationFrame(this.raf); clearTimeout(this.timer); this.raf = 0; this.timer = 0; this.last = 0; this.deco?.remove(); this.deco = null; this.front?.remove(); this.front = null; }
  destroy() { this.clear(); if (this.images && !this.ready) { this.gen++; this.images = null; } }
  kick() { if (!this.raf && !this.timer) this.raf = requestAnimationFrame((t) => this.frame(t)); }
  frame(ms) {
    this.raf = 0;
    const c = this.card; if (!c.isConnected || !this.deco) return;
    if (document.hidden || c._el.card.classList.contains("off")) { this.last = 0; this.timer = setTimeout(() => { this.timer = 0; this.kick(); }, 800); return; } /* nothing to see: no drawing */
    if (ms - this.last >= XMAS_FRAME - 4) {
      const still = this.still(), dt = this.last ? Math.min(.1, (ms - this.last) / 1000) : 0; this.last = ms;
      if (this.since >= 0) { this.since += dt; if (this.since > 7) this.since = -99; }
      this.paint(still ? 6 : ms / 1000 + 20, still, this.since < 0 ? 99 : this.since);
      if (still) return; /* reduced motion: one still picture, drawn again with the next update */
    }
    this.kick();
  }
  paint(t, still, s) {
    const el = this.card._el, lamps = el.sky.querySelector(".xml"), back = el.sky.querySelector(".xmf"); if (!lamps || !back) return;
    const w = el.hero.clientWidth, h = el.hero.clientHeight; if (!w || !h) return;
    this.paintScene(lamps.getContext("2d"), t, still);
    this.paintCar(s); this.paintBulbs(t, still, s);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.paintSnow(back, this.far, t, w, h, dpr); this.paintSnow(this.front, this.near, t, w, h, dpr);
  }
  photoLamps(x, list, t, still, k0) {
    const glow = xmasArt().glow.w;
    for (const b of list) {
      const k = still ? .9 : b.g ? .5 + .5 * Math.sin(t * b.v * XMAS_TURN * .7 + b.p) : b.q < .25 ? .92 : XMAS_PROGRAMS[0](b, t), R = b.g ? 7 : 8, a = (1 - k) * k0 * .92; b.k = k * k0;
      if (a > .03) { x.globalAlpha = a; x.fillStyle = b.fill || (b.fill = this.offFill(x, b, R)); x.beginPath(); x.arc(b.x, b.y, R, 0, XMAS_TURN); x.fill(); }
    }
    x.globalCompositeOperation = "lighter";
    for (const b of list) { const R = b.g ? 15 : 21; x.globalAlpha = b.k * .62; x.drawImage(glow, b.x - R, b.y - R, R * 2, R * 2); }
    x.globalCompositeOperation = "source-over"; x.globalAlpha = 1;
  }
  offFill(x, b, R) { const g = x.createRadialGradient(b.x, b.y, 0, b.x, b.y, R), c = b.off.join(","); g.addColorStop(0, `rgba(${c},1)`); g.addColorStop(.55, `rgba(${c},.85)`); g.addColorStop(1, `rgba(${c},0)`); return g; }
  paintScene(x, t, still) {
    const [bx, by, bw, bh] = XMAS_LAMP_BOX, k = 880 / bw, glow = xmasArt().glow.w;
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, 880, 320); x.setTransform(k, 0, 0, k, -bx * k, -by * k);
    this.photoLamps(x, this.lamps, t, still, 1);
    const [sx, sy] = XMAS_STAR, a = still ? .9 : .72 + .28 * Math.sin(t * 1.15); x.globalCompositeOperation = "lighter";
    x.globalAlpha = a * .85; x.drawImage(glow, sx - 70, sy - 70, 140, 140); x.globalAlpha = a * .5; x.drawImage(glow, sx - 4, sy - 62, 8, 124); x.drawImage(glow, sx - 62, sy - 4, 124, 8);
    x.globalCompositeOperation = "source-over"; x.globalAlpha = 1;
  }
  /* snow, wreath and cable: drawn while they arrive, then left alone */
  paintCar(s) {
    const key = s > 6 ? "done" : String(s); if (this.drawnCar === key) return; this.drawnCar = key;
    const x = this.deco.firstChild.getContext("2d"), [bx, by, bw, bh] = XMAS_CAR_BOX, p = xmasEase((s - .4) / 5);
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.clearRect(0, 0, bw, bh);
    if (p >= 1) x.drawImage(this.images.snow, 0, 0);
    else if (p > 0) { /* the snow gathers in patches that grow together */
      const r = xmasRandom(5), soft = xmasArt().soft;
      for (let i = 0; i < 260; i++) { const px = r() * bw, py = r() * bh, at = r() * .7, R = 125 * xmasEase((p - at) / .3); if (R > 1) x.drawImage(soft, px - R, py - R * .6, R * 2, R * 1.2); }
      x.globalCompositeOperation = "source-in"; x.drawImage(this.images.snow, 0, 0); x.globalCompositeOperation = "source-over";
    }
    x.setTransform(1, 0, 0, 1, -bx, -by);
    x.globalAlpha = xmasEase(s - 1); x.drawImage(this.images.wreath, 170, 1060); x.globalAlpha = 1;
    const wire = this.string.wire, m = Math.floor(wire.length * xmasEase((s - .8) / 1.6)); if (m < 2) return;
    for (const [w, col, dy] of [[4.2, "rgba(0,0,0,.4)", 2.4], [2.3, "rgb(16,40,28)", 0], [.8, "rgba(150,190,165,.42)", -.7]]) {
      x.lineWidth = w; x.strokeStyle = col; x.lineCap = x.lineJoin = "round"; x.beginPath();
      for (let i = 0; i < m; i += 3) i ? x.lineTo(wire[i][0], wire[i][1] + dy) : x.moveTo(wire[i][0], wire[i][1] + dy);
      x.stroke();
    }
  }
  paintBulbs(t, still, s) {
    const x = this.deco.lastChild.getContext("2d"), [bx, by, bw, bh] = XMAS_CAR_BOX, art = xmasArt(), bulbs = this.string.bulbs;
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, bw, bh); x.setTransform(1, 0, 0, 1, -bx, -by);
    this.photoLamps(x, this.wreath, t, still, xmasEase(s - 1.4));
    for (const b of bulbs) { b.k = (still ? 1 : xmasLight(b, t)) * xmasClamp((s - 1.6 - b.i * .045) / .35); b.there = xmasClamp((s - .8 - b.i * .03) / .2); }
    x.globalCompositeOperation = "lighter"; for (const b of bulbs) if (b.k > .02) { x.globalAlpha = b.k * .4; x.drawImage(art.glow[b.c], b.x - 60, b.y - 38, 120, 106); }
    x.globalCompositeOperation = "source-over";
    for (const b of bulbs) { if (!b.there) continue; const h = 48 * b.s, w = 36 * b.s, c = Math.cos(b.a), q = Math.sin(b.a); x.setTransform(c, q, -q, c, b.x - bx, b.y - by); x.globalAlpha = b.there; x.drawImage(art.glass[b.c][0], -w / 2, -2, w, h); x.globalAlpha = b.there * b.k; x.drawImage(art.glass[b.c][1], -w / 2, -2, w, h); }
    x.setTransform(1, 0, 0, 1, -bx, -by); x.globalCompositeOperation = "lighter"; for (const b of bulbs) if (b.k > .02) { x.globalAlpha = b.k; x.drawImage(art.glow[b.c], b.x - 31, b.y - 24, 62, 62); }
    x.globalCompositeOperation = "source-over"; x.globalAlpha = 1;
  }
  /* the wind comes in slow gusts; near flakes move more than far ones */
  paintSnow(canvas, flakes, t, w, h, dpr) {
    const cw = Math.round(w * dpr), ch = Math.round(h * dpr); if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    const x = canvas.getContext("2d"), art = xmasArt().flakes, u = Math.max(.8, Math.min(1.5, w / 440)), wind = -9 * t + 34 * Math.sin(t * .21) + 17 * Math.sin(t * .53 + 1) + 7 * Math.sin(t * 1.13 + 2), pw = w + 40, ph = h + 40;
    x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
    for (const f of flakes) { const S = f.s * u * 2, y = (f.y * ph + f.v * t) % ph - 20, X = ((f.x * pw + wind * f.wind + Math.sin(t * f.q + f.p) * f.w) % pw + pw) % pw - 20; x.globalAlpha = f.a; x.drawImage(art[f.sprite], X - S, y - S, S * 2, S * 2); }
    x.globalAlpha = 1;
  }
}
DeepalS05Card.prototype._xmasPart = function () { return this._xmas || (this._xmas = new CompanionXmas(this)); };
registerCardComponent({ id: "xmas", update: (card) => { if (card._c && card._el) card._xmasPart().update(); }, mount: (card) => { if (card._built && card._c && card._el) card._xmasPart().update(); }, destroy: (card) => card._xmas?.destroy() });
