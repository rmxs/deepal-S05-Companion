/* Air from the dashboard vents: the one drawing of moving air. Soft wisps leave a vent, widen, slow down, curl and fade; no
   wisp is drawn twice the same way. It draws on one canvas over the dashboard photo (points of that photo, 510 x 285) and reads
   two style values of the canvas while it runs: --a2 (colour) and --sp (speed, from the fan level). A new reading therefore
   changes the running air and never starts it again. It sends nothing and holds no state of the car. */
const AIR_W = 510, AIR_H = 285, AIR_TURN = Math.PI * 2, AIR_FRAME = 1000 / 30, AIR_FADE = 700, AIR_PALE = 226, AIR_TINT = [112, 172]; /* whiteness (0 to 255) away from the vents; at a vent and near it */
/* where the air leaves (x, y, half width), the point it bends at, where it ends, how wide it gets, wisps, strength; the left vent is behind the steering wheel */
const AIR_STREAMS = [
  { from: [78, 122, 17], bend: [36, 140], to: [16, 236], wide: 30, n: 26, a: .8, wheel: true },
  { from: [240, 172, 15], bend: [226, 204], to: [168, 266], wide: 48, n: 34, a: 1 },
  { from: [274, 172, 15], bend: [288, 204], to: [346, 266], wide: 48, n: 34, a: 1 },
  { from: [436, 124, 27], bend: [440, 160], to: [420, 246], wide: 40, n: 32, a: .85 },
];
const AIR_WHEEL = [115, 137, 71, 65]; /* the steering wheel in the photo: centre and radii */
const airHash = (n) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
/* a wisp is a soft spot broken up by smooth noise that is stretched along the flow, so it looks like thin air and not like a ball */
let airSprites = null;
function airWisps() {
  if (airSprites) return airSprites;
  const S = 96, cell = (x, y, k) => airHash(x * 17.3 + y * 311.7 + k * 74.7), ease = (f) => f * f * (3 - 2 * f);
  const noise = (x, y, k) => { const i = Math.floor(x), j = Math.floor(y), u = ease(x - i), v = ease(y - j), a = cell(i, j, k), b = cell(i + 1, j, k), c = cell(i, j + 1, k), d = cell(i + 1, j + 1, k); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
  return (airSprites = [0, 1, 2, 3, 4, 5].map((k) => {
    const c = document.createElement("canvas"); c.width = c.height = S;
    const g = c.getContext("2d"), im = g.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const X = x / S * 2 - 1, Y = y / S * 2 - 1, edge = Math.max(0, 1 - X * X - Y * Y), w = noise(x / 30, y / 30, k + 40) * 1.6;
      const n = noise(x / 34 + w, y / 17 + w * 1.4, k) * .74 + noise(x / 18 + w, y / 8 + w * 2, k + 9) * .26, i = (y * S + x) * 4;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = 255; im.data[i + 3] = 255 * edge * edge * Math.min(1, Math.max(0, (n - .08) * .95));
    }
    g.putImageData(im, 0, 0); return c;
  }));
}
class CompanionAirflow {
  /* seen(): whether the canvas can be seen now. Outside it nothing is drawn and no frame is asked for. */
  constructor(canvas, seen) {
    this.cv = canvas; this.seen = seen; this.on = false; this.raf = 0; this.last = 0; this.until = 0; this.t = 40; this.rgb = null;
    this.onVis = () => { if (!document.hidden) this.kick(); };
    document.addEventListener("visibilitychange", this.onVis);
  }
  still() { return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches; }
  /* called with every render of the window: only a change of on/off does something, a running flow goes on */
  set(on) {
    if (this.on && !on) this.until = performance.now() + AIR_FADE; /* the picture fades out (CSS) while it still moves */
    this.on = on; this.kick();
  }
  live() { return this.cv.isConnected && !document.hidden && this.seen() && (this.on || performance.now() < this.until); }
  kick() { if (!this.raf && this.live()) this.raf = requestAnimationFrame((ms) => this.frame(ms)); }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; this.last = 0; }
  destroy() { this.stop(); document.removeEventListener("visibilitychange", this.onVis); }
  frame(ms) {
    this.raf = 0;
    if (!this.live()) { this.last = 0; return; }
    const still = this.still();
    if (still || ms - this.last >= AIR_FRAME - 4) {
      const dt = this.last ? Math.min(.1, (ms - this.last) / 1000) : 0; this.last = ms;
      if (!still) this.t += dt * (Number(this.cv.style.getPropertyValue("--sp")) || 1);
      this.tint(still ? 1 : 1 - Math.exp(-dt * 5)); this.paint(this.t);
      if (still) { this.last = 0; return; } /* reduced motion: one still picture, drawn again with the next render */
    }
    this.kick();
  }
  /* the colour glides to the wanted one */
  tint(k) {
    const want = (this.cv.style.getPropertyValue("--a2").match(/\d+/g) || [142, 197, 255]).map(Number);
    this.rgb = this.rgb ? this.rgb.map((x, i) => x + (want[i] - x) * k) : want;
  }
  paint(t) {
    const cv = this.cv, w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
    const q = Math.min(1.5, window.devicePixelRatio || 1, 900 / w), cw = Math.round(w * q), ch = Math.round(h * q);
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    const x = cv.getContext("2d"), k = Math.max(cw / AIR_W, ch / AIR_H), ox = (cw - AIR_W * k) / 2, oy = (ch - AIR_H * k) / 2, art = airWisps(); /* placed like the photo: object-fit cover */
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = "source-over"; x.globalAlpha = 1; x.clearRect(0, 0, cw, ch);
    AIR_STREAMS.forEach((s, j) => {
      this.stream(x, s, j, t, k, ox, oy, art);
      if (s.wheel) { /* the wheel stands in front of this air */
        x.setTransform(k, 0, 0, k * AIR_WHEEL[3] / AIR_WHEEL[2], ox + AIR_WHEEL[0] * k, oy + AIR_WHEEL[1] * k); x.globalCompositeOperation = "destination-out"; x.globalAlpha = 1;
        const g = x.createRadialGradient(0, 0, AIR_WHEEL[2] * .95, 0, 0, AIR_WHEEL[2] * 1.03); g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(1, "rgba(0,0,0,0)");
        x.fillStyle = g; x.beginPath(); x.arc(0, 0, AIR_WHEEL[2] * 1.03, 0, AIR_TURN); x.fill(); x.globalCompositeOperation = "source-over";
      }
    });
    /* air is nearly white: the colour is a tint, full where the air leaves a vent and gone where it spreads */
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = "source-in";
    /* white(n): the colour with as much white as its weakest part needs to reach n. So a strong yellow or orange gets more white
       than a pale blue, and every colour of the settings looks like tinted air, not like dust or smoke */
    const low = Math.min(...this.rgb), white = (n) => { const m = Math.max(0, (n - low) / (256 - low)); return this.rgb.map((c) => Math.round(c + (255 - c) * m)).join(","); };
    const [near, tint] = AIR_TINT.map(white);
    x.fillStyle = `rgb(${white(AIR_PALE)})`; x.fillRect(0, 0, cw, ch); x.globalCompositeOperation = "source-atop";
    for (const { from: [vx, vy], wide } of AIR_STREAMS) {
      const X = ox + vx * k, Y = oy + vy * k, R = (wide + 80) * k, g = x.createRadialGradient(X, Y, 0, X, Y, R);
      g.addColorStop(0, `rgba(${near},1)`); g.addColorStop(.32, `rgba(${tint},.95)`); g.addColorStop(1, `rgba(${tint},0)`);
      x.fillStyle = g; x.fillRect(X - R, Y - R, R * 2, R * 2);
    }
    x.globalCompositeOperation = "source-over";
  }
  stream(x, s, j, t, k, ox, oy, art) {
    const [x0, y0, w0] = s.from, [bx, by] = s.bend, [x1, y1] = s.to;
    const gust = .8 + .2 * Math.sin(t * .7 + j * 2.1) * Math.sin(t * .43 + j), lean = Math.sin(t * .37 + j * 1.7) * 5 + Math.sin(t * .83 + j * 2.9) * 3;
    for (let i = 0; i < s.n; i++) {
      const id = i + j * 100, life = t * (.3 + airHash(id) * .16) + airHash(id + 7.3), turn = Math.floor(life), a = life - turn, r = airHash(id * 3.1 + turn * 5.77), r2 = airHash(id * 1.7 + turn * 9.13);
      const p = 1 - Math.pow(1 - a, 1.55), e = 1 - p, u = (r * 2 - 1), far = .75 + r2 * .35; /* fast at the vent, slower as it spreads */
      const P = p * far, E = 1 - P, cx = E * E * x0 + 2 * E * P * bx + P * P * x1, cy = E * E * y0 + 2 * E * P * by + P * P * y1;
      let dx = 2 * E * (bx - x0) + 2 * P * (x1 - bx), dy = 2 * E * (by - y0) + 2 * P * (y1 - by); const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
      /* curl: neighbours share the slow part, so the stream bends as one, and the small part grows with the distance */
      const wave = p * (lean + 7 * Math.sin(p * 4 - t * 1.5 + u * 1.3 + j) + 2.5 * Math.sin(p * 9 - t * 2.3 + u * 3 + j * 2)), side = u * (w0 + (s.wide - w0) * p);
      const spin = Math.max(0, 1 - p * 1.1), X = cx + side * (Math.abs(dy) * (1 - p) + p) + wave * dy, Y = cy - wave * dx * .6 + side * -dx * p * .5;
      const len = 16 + 46 * p, thick = 6 + 27 * p * (.7 + r2 * .6), slope = p * .16 * Math.cos(p * 4 - t * 1.5 + u * 1.3 + j) + u * .22 * p, ang = Math.atan2(dy, dx) - slope - u * .12 * spin;
      x.globalAlpha = Math.min(1, a * 9) * Math.pow(e, .9) * s.a * gust * (.66 + r2 * .3); if (x.globalAlpha < .004) continue;
      const c = Math.cos(ang) * k, q = Math.sin(ang) * k; x.setTransform(c, q, -q, c, ox + X * k, oy + Y * k);
      x.drawImage(art[(id + turn) % art.length], -len, -thick, len * 2, thick * 2);
    }
  }
}
