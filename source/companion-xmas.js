/* The Christmas costume of the 3/4 Car View. companion-costumes.js says when it is worn (the setting, or its calendar). It draws snow and lights only: it reads the lock and the doors like the scene does, and never sends a command.
   All positions are in the picture's own pixels (1320x1503, three for each point of a 440 px wide card); the car's frame in them is XMAS_CAR. */
const XMAS_H = 1503, XMAS_CAR = { x: -66.06, y: 588.87, w: 1425.6, h: 950.4 };
const XMAS_LAMP_BOX = [0, 600, 1320, 480], XMAS_CAR_BOX = [130, 790, 1100, 480], XMAS_STAR = [1232, 682];
/* the lamps of the picture: x, y, 1 = on the building (calmer), then the colour that shows the lamp switched off */
const XMAS_SCENE = [[1169,951,0,109,89,62],[1294,951,0,109,89,62],[1224,885,0,43,31,17],[1239,885,0,43,31,17],[1220,802,0,89,67,43],[1243,802,0,89,67,43],[1228,983,0,90,65,42],[1152,1000,0,103,84,62],[1311,1000,0,103,84,62],[1221,854,0,100,89,81],[1242,854,0,100,89,81],[1158,920,0,94,77,62],[1305,920,0,94,77,62],[1181,957,0,79,61,36],[1282,957,0,79,61,36],[1214,782,0,94,76,53],[1249,782,0,94,76,53],[1172,885,0,89,72,55],[1291,885,0,89,72,55],[1172,1001,0,79,59,39],[1291,1001,0,79,59,39],[1205,979,0,98,77,59],[1258,979,0,98,77,59],[1195,830,0,103,87,72],[1268,830,0,103,87,72],[1179,854,0,86,69,56],[1284,854,0,86,69,56],[1205,938,0,54,41,25],[1258,938,0,54,41,25],[1197,1046,0,80,67,58],[1265,1046,0,83,68,58],[1225,931,0,63,47,29],[1238,931,0,63,47,29],[1159,964,0,76,58,37],[1304,964,0,76,58,37],[1222,915,0,64,47,30],[1241,915,0,64,47,30],[1146,844,0,76,63,53],[1317,844,0,73,61,50],[1278,1046,0,71,62,56],[1184,1047,0,74,64,59],[61,791,1,85,69,53],[162,892,1,84,73,62],[110,844,1,84,75,65],[79,807,1,69,54,41],[1068,873,1,104,82,77],[252,822,1,93,82,72],[80,792,1,79,64,54],[93,804,1,90,70,56],[19,808,1,67,53,40],[228,935,1,90,76,66],[59,885,1,92,69,47],[12,883,1,120,91,63],[45,955,1,106,79,53],[73,885,1,111,83,55],[1092,892,1,96,83,75],[35,941,1,94,72,46],[29,872,1,115,89,61],[16,958,1,64,40,16],[48,874,1,107,83,60],[239,825,1,88,78,68],[139,948,1,85,61,45],[450,858,1,88,83,80],[25,928,1,78,59,32],[9,864,1,85,65,47],[34,807,1,69,56,46],[39,885,1,101,77,54],[232,891,1,100,82,72],[98,937,1,117,85,55],[11,937,1,83,64,44],[50,899,1,105,77,54],[44,980,0,91,66,34],[45,955,0,107,80,54],[37,963,0,76,51,24],[35,941,0,93,70,44],[16,958,0,64,40,17],[25,928,0,78,59,32],[15,946,0,85,58,32],[33,978,0,79,59,35],[54,1003,0,70,49,27],[10,1005,0,61,43,22],[21,1013,0,80,58,36],[50,899,0,106,78,55],[55,985,0,96,67,44]];
const XMAS_WREATH = [[280,1188,78,58,29],[278,1160,88,72,40],[213,1167,68,59,31],[253,1198,86,69,35],[305,1096,84,32,26],[272,1109,86,71,36],[206,1109,69,57,31],[281,1116,81,71,40],[197,1125,80,70,45],[292,1158,81,55,33],[235,1192,79,54,45],[278,1129,72,48,32],[203,1150,74,47,33],[266,1184,77,42,25]];
/* the cable on the car, from the left headlamp over the wing and the roof line to the tail */
const XMAS_CABLE = [[103,713],[150,729],[205,737],[262,734],[312,725],[352,716],[392,701],[440,687],[474,672],[491,646],[508,613],[526,587],[549,568],[585,558],[628,555],[668,560],[698,572],[722,590],[745,602],[772,615]];
const XMAS_COLOURS = { w: [255,196,104], r: [255,52,44], g: [52,226,104], b: [72,142,255] };
const XMAS_KEY = "deepal-companion-xmas"; /* the choice of the former button, kept in the browser; only removed now */
const XMAS_FRAME = 33; /* about 30 pictures a second */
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
    this.on = this.worn(); this.shown = false; lsWrite(XMAS_KEY, null);
    this.string = xmasString(); this.far = xmasFlakes(XMAS_FAR); this.near = xmasFlakes(XMAS_NEAR);
    this.lamps = XMAS_SCENE.map(([x, y, g, ...off], i) => ({ x, y, g, off, p: (i * 2.399) % XMAS_TURN, v: .16 + (i * 37 % 17) / 60, q: (i * 13 % 10) / 10 }));
    this.wreath = XMAS_WREATH.map(([x, y, ...off], i) => ({ x, y, g: 0, off, p: (i * 2.4) % XMAS_TURN, v: .2 + (i % 5) * .05, q: 1 }));
  }
  worn() { return this.card._costumePart().now() === "xmas"; }
  offered() { return this.card._costumePart().offered(); }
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
  sky() { return `<img class="xms" src="${esc(this.images.scene.src)}" alt="" draggable="false"><canvas class="xml" width="880" height="320"></canvas>${skyRing("night")}<canvas class="xmf"></canvas>`; }
  update() {
    const c = this.card, el = c._el; if (!el || !c._c || !c.isConnected) return;
    const worn = this.worn(); if (worn !== this.on) { this.on = worn; this.failed = false; this.since = worn && !this.still() ? 0 : -99; this.drawnCar = ""; } /* put on now: it arrives piece by piece */
    if (this.on && this.offered()) this.load();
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
    costumeCut(c, this.deco, "xmas", [...this.deco.children].map((e) => [e, "xmas", 13.753, 21.163, 77.16, 50.506])); /* .xmc in card-xmas.css: a cable and snow drawn on closed doors would float in the air when one is open */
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
/* ---- Christmas in the top view: snow and a wreath on the car (one picture), the cable with the same lamps and programs as above, snow that falls away from the eye,
   and a snowy ground. companion-costumes.js puts it on and takes it off. The cable is in the car's 750x750 box, the car facing up. */
const XMAS_TOP_HALF = [[298,616],[292,560],[291,475],[290,410],[286,350],[277,300],[268,260],[263,220],[262,180],[267,145],[283,118],[315,102],[374.5,95]];
const XMAS_TOP_LOOP = [...XMAS_TOP_HALF, ...XMAS_TOP_HALF.slice(0, -1).reverse().map(([x, y]) => [749 - x, y]), [443,664], [374.5,671], [306,664], [298,616]];
const XMAS_TOP_BOX = [215, 60, 320, 640], XMAS_TOP_K = 1.6; /* the canvases over the car, in the box; their pixels for each of its points */
const XMAS_TOP_ROAD = { "road-day": { "#3d5a34": "#c6d2e2", "#2f4a2a": "#dfe8f3", "#4a6b3b": "#eef3fa", "#385630": "#cfdbe9", "#6d665a": "#d5deea", "#4a4e55": "#59606b" }, "road-night": { "#0b0f14": "#2a3550", "#0f1a15": "#4a5a7c", "#132019": "#5d6e92", "#1d2128": "#262c38" } }; /* grass and asphalt of the drawn road under snow */
function xmasTopString() {
  const wire = [], bulbs = [], line = [], rnd = xmasRandom(9), order = ["r", "w", "g", "w", "b", "w"], P = XMAS_TOP_LOOP; let left = 4, run = 0;
  for (let i = 0; i < P.length - 1; i++) { /* a smooth curve through the points */
    const p = [P[Math.max(0, i - 1)], P[i], P[i + 1], P[Math.min(P.length - 1, i + 2)]];
    for (let s = 0; s < 24; s++) { const t = s / 24, at = (k) => .5 * (2 * p[1][k] + (p[2][k] - p[0][k]) * t + (2 * p[0][k] - 5 * p[1][k] + 4 * p[2][k] - p[3][k]) * t * t + (3 * p[1][k] - p[0][k] - 3 * p[2][k] + p[3][k]) * t * t * t); line.push([at(0), at(1)]); }
  }
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, ay] = line[i], [bx, by] = line[i + 1], L = Math.hypot(bx - ax, by - ay), nx = -(by - ay) / L, ny = (bx - ax) / L, side = nx * (ax - 374.5) + ny * (ay - 384) > 0 ? 1 : -1;
    for (let d = 0; d < L; d += .5) {
      run += .5; const u = d / L, bow = Math.abs(Math.sin(run * Math.PI / 62)) * 4.6, x = ax + (bx - ax) * u + nx * side * bow, y = ay + (by - ay) * u + ny * side * bow; wire.push([x, y]);
      if ((left -= .5) < 0) { left = 13.2; const n = bulbs.length; bulbs.push({ x, y, c: order[n % 6], a: Math.atan2(-nx * side, ny * side) + (rnd() - .5) * .9, p: rnd() * XMAS_TURN, v: .2 + rnd() * .22, i: n, s: .30 + rnd() * .04 }); }
    }
  }
  return { wire, bulbs };
}
class CompanionXmasTop {
  constructor(card, box, folder) {
    this.card = card; this.box = box; this.folder = folder; this.raf = 0; this.timer = 0; this.last = 0; this.dead = false; this.items = []; this.string = xmasTopString();
    const rnd = xmasRandom(31); this.flakes = Array.from({ length: 250 }, (_, i) => ({ x: rnd() * 1.3 - .15, y: rnd() * 1.3 - .15, o: rnd(), v: (i < 12 ? .30 : .17) * (.75 + rnd() * .5), s: i < 12 ? 3.4 : 1.25 + 1.5 * rnd() * rnd(), a: .65 + rnd() * .35, w: 6 + rnd() * 14, p: rnd() * XMAS_TURN, q: .5 + rnd(), big: i < 12 }));
  }
  /* everything appears together, or the car stays without a costume */
  async start() {
    const pic = async (n) => { const i = new Image(); i.alt = ""; i.draggable = false; i.src = layerAsset(`${this.folder}${n}.webp`); await i.decode(); return i; };
    const [car, floor, at] = await Promise.all([pic("xmas"), pic("xmas-ground"), fetch(layerAsset(`${this.folder}xmas.json`)).then((r) => { if (!r.ok) throw new Error("xmas"); return r.json(); })]); if (this.dead) return;
    const lamp = (off) => ([x, y], i) => ({ x, y, off, p: (i * 2.399) % XMAS_TURN, v: .16 + (i * 37 % 17) / 60, q: (i * 13 % 10) / 10 });
    this.lamps = at.tree.map(lamp("30,30,22")); this.wreath = at.wreath.map(lamp("84,65,48")).map((b, i) => ({ ...b, q: 1, v: .2 + (i % 5) * .05 })); this.floor = floor.src;
    const [x, y, w, h] = at.car, [bx, by, bw, bh] = XMAS_TOP_BOX; car.style.cssText = `left:${x}%;top:${y}%;width:${w}%;height:${h}%`;
    this.cable = xmasCanvas(bw * XMAS_TOP_K, bh * XMAS_TOP_K); this.bulbs = xmasCanvas(bw * XMAS_TOP_K, bh * XMAS_TOP_K); for (const c of [this.cable, this.bulbs]) c.className = "xmt";
    this.box.append(car, this.cable, this.bulbs); this.items = [[car, "xmas", x, y, w, h], ...[this.cable, this.bulbs].map((c) => [c, "xmas-lights", bx / 7.5, by / 7.5, bw / 7.5, bh / 7.5])];
    this.front = document.createElement("canvas"); this.front.className = "xmf xmn"; this.front.setAttribute("aria-hidden", "true");
    const g = this.cable.getContext("2d"), K = XMAS_TOP_K; g.setTransform(K, 0, 0, K, -bx * K, -by * K); g.lineJoin = "round";
    for (const [width, colour, dx] of [[2.6, "rgba(0,0,0,.4)", -1.4], [1.5, "rgb(16,40,28)", 0], [.5, "rgba(150,190,165,.42)", .4]]) { g.lineWidth = width; g.strokeStyle = colour; g.beginPath(); this.string.wire.forEach(([a, b], i) => i % 3 || (i ? g.lineTo(a + dx, b) : g.moveTo(a + dx, b))); g.stroke(); }
    this.ground(); this.kick();
  }
  /* snow over the parking bay or beside the road; the card's own ground comes back when the costume goes */
  ground() {
    if (this.dead || !this.floor) return; const el = this.card._el.sky, p = el.dataset.p || "", bay = p.startsWith("bay"), road = !bay && el.querySelector("svg.road");
    el.classList.toggle("snowy", bay);
    if (!bay) el.querySelector(".xmg")?.remove();
    else if (!el.querySelector(".xmg")) { const g = document.createElement("div"), i = new Image(), c = xmasCanvas(1320, 1501); g.className = "xmg"; i.alt = ""; i.src = this.floor; g.append(i, c); el.append(g); }
    if (road && !road.dataset.snow && XMAS_TOP_ROAD[p]) { road.dataset.snow = "1"; road.innerHTML = road.innerHTML.replace(/#[0-9a-f]{6}/g, (h) => XMAS_TOP_ROAD[p][h] || h); }
  }
  kick() { if (!this.dead && !this.raf && !this.timer) this.raf = requestAnimationFrame((t) => this.frame(t)); }
  frame(ms) {
    this.raf = 0; const el = this.card._el; if (this.dead || !this.card.isConnected || !this.front) return;
    if (document.hidden || el.card.classList.contains("off")) { this.timer = setTimeout(() => { this.timer = 0; this.kick(); }, 800); return; } /* nothing to see: no drawing */
    if (this.front.parentNode !== el.hero) el.bayover.after(this.front);
    if (ms - this.last >= XMAS_FRAME - 4) { const still = costumeCalm(); this.last = ms; this.paint(still ? 26 : ms / 1000 + 20, still); if (still) { this.timer = setTimeout(() => { this.timer = 0; this.kick(); }, 2000); return; } }
    this.kick();
  }
  /* the small lamps of the tree and the wreath are in the picture: they are darkened and lit again */
  small(x, list, t, still, R, G) {
    const glow = xmasArt().glow.w;
    for (const b of list) {
      b.k = still ? .9 : b.q < .25 ? .92 : XMAS_PROGRAMS[0](b, t); const a = (1 - b.k) * .92; if (a <= .03) continue;
      if (!b.fill) { b.fill = x.createRadialGradient(b.x, b.y, 0, b.x, b.y, R); for (const [o, k] of [[0, 1], [.55, .8], [1, 0]]) b.fill.addColorStop(o, `rgba(${b.off},${k})`); }
      x.globalAlpha = a; x.fillStyle = b.fill; x.fillRect(b.x - R, b.y - R, 2 * R, 2 * R);
    }
    x.globalCompositeOperation = "lighter"; for (const b of list) { x.globalAlpha = b.k * .62; x.drawImage(glow, b.x - G, b.y - G, G * 2, G * 2); }
    x.globalCompositeOperation = "source-over"; x.globalAlpha = 1;
  }
  paint(t, still) {
    const art = xmasArt(), x = this.bulbs.getContext("2d"), all = this.string.bulbs, K = XMAS_TOP_K, [bx, by] = XMAS_TOP_BOX, turn = (c = 1, s = 0, px = 0, py = 0) => x.setTransform(K * c, K * s, -K * s, K * c, (px - bx) * K, (py - by) * K);
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, this.bulbs.width, this.bulbs.height); turn(); this.small(x, this.wreath, t, still, 4.6, 13); for (const b of all) b.k = still ? 1 : xmasLight(b, t);
    x.globalCompositeOperation = "lighter"; for (const b of all) { x.globalAlpha = b.k * .4; x.drawImage(art.glow[b.c], b.x - 34, b.y - 34, 68, 68); } x.globalCompositeOperation = "source-over";
    for (const b of all) { const w = 36 * b.s, h = 48 * b.s; turn(Math.cos(b.a), Math.sin(b.a), b.x, b.y); x.globalAlpha = 1; x.drawImage(art.glass[b.c][0], -w / 2, -1, w, h); x.globalAlpha = b.k; x.drawImage(art.glass[b.c][1], -w / 2, -1, w, h); }
    turn(); x.globalCompositeOperation = "lighter"; for (const b of all) { x.globalAlpha = b.k; x.drawImage(art.glow[b.c], b.x - 17, b.y - 17, 34, 34); } x.globalCompositeOperation = "source-over"; x.globalAlpha = 1;
    const tree = this.card._el.sky.querySelector(".xmg > canvas"); if (tree) { const y = tree.getContext("2d"); y.clearRect(0, 0, 1320, 1501); this.small(y, this.lamps, t, still, 5.5, 19); }
    this.fall(t);
  }
  /* a flake starts large, close to the eye, drifts with the wind, gets smaller and settles */
  fall(t) {
    const c = this.front, el = this.card._el.hero, w = el.clientWidth, h = el.clientHeight, d = Math.min(2, window.devicePixelRatio || 1); if (!w || !h) return;
    if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
    const x = c.getContext("2d"), art = xmasArt().flakes, u = Math.max(.8, Math.min(1.5, w / 440)), wind = 26 + 16 * Math.sin(t * .21) + 9 * Math.sin(t * .53 + 1); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h);
    for (const f of this.flakes) {
      const age = t * f.v + f.o, n = Math.floor(age), g = age - n, z = 1 - g, k = 1 + .75 * z, px = (f.x + n * .377) % 1.3 - .15, py = (f.y + n * .613) % 1.3 - .15, S = f.s * u * (.75 + 2.1 * z * z);
      const X = w / 2 + (px * w - w / 2) * k + wind * u * z * 1.6 + Math.sin(t * f.q + f.p) * f.w * z, Y = h / 2 + (py * h - h / 2) * k + 14 * u * z + Math.cos(t * f.q * .8 + f.p) * f.w * .7 * z;
      x.globalAlpha = f.a * Math.min(1, g * 5) * Math.min(1, z * 6) * (f.big ? .42 * z + .1 : .55 + .45 * g); x.drawImage(art[f.big || z > .72 ? 1 : 0], X - S, Y - S, S * 2, S * 2);
    }
    x.globalAlpha = 1;
  }
  destroy() {
    this.dead = true; cancelAnimationFrame(this.raf); clearTimeout(this.timer); this.front?.remove(); const c = this.card, el = c._el?.sky; if (!el) return;
    el.classList.remove("snowy"); el.querySelector(".xmg")?.remove();
    if (el.querySelector("svg.road[data-snow]")) { c._skyP = undefined; c._skySet(c._el.hero.dataset.style === "carview" && !c._el.hero.classList.contains("chgscene")); }
  }
}
DeepalS05Card.prototype._xmasPart = function () { return this._xmas || (this._xmas = new CompanionXmas(this)); };
registerCardComponent({ id: "xmas", update: (card) => { if (card._c && card._el) card._xmasPart().update(); }, mount: (card) => { if (card._built && card._c && card._el) card._xmasPart().update(); }, destroy: (card) => card._xmas?.destroy() });
