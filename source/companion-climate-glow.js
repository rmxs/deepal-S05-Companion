/* The light behind the round climate button of the Temperature tile (climate_ui "circle"), and the target temperature in it.
   While the climate runs, a thin light stands behind the edge of the button: a short arc while the inside temperature is far
   from the target, a closed ring when it is there. At a start seen by this card the light wakes and the number runs from the
   inside temperature to the target; a new target rolls in from the old one. In between nothing is drawn: only a slow turn of
   the finished picture goes on, which the browser does by itself.
   The tile's markup is written again with every reading, so the canvas and the state live here and move to the new button.
   It sends nothing. Degrees are C for the distance; the shown numbers are the card's own. */
const GLOW_SIZE = 192, GLOW_MID = 96, GLOW_R = 55.4; /* the picture's own points: the button is 112 of them wide, the rest is light around it */
const GLOW_WAKE = 1900, GLOW_REST = 2100, GLOW_OUT = 450; /* ms: start and running number; coming to rest on the target; switching off */
const GLOW_AT = -Math.PI * .75, GLOW_FAR = 10; /* where the light stands: top left, the part of the button the tile never cuts; degrees that count as far */
const GLOW_STEP = .41; /* height of one number in the roll, as a part of the button (the same as .kt in card-tile-details.css) */
class CompanionClimateGlow {
  constructor() { this.on = null; this.cv = null; this.raf = 0; this.width = 0; this.seen = true; this.roll = null; this.reset(); }
  reset() { this.cur = this.goal = this.want = null; this.known = false; this.warm = false; this.start = this.rest = -Infinity; this.near = false; this.end = 0; this.last = 0; this.roll = null; this.text = null; }
  still() { return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches; }
  /* called after every render with the button now in the page (null: another design).
     s: on, now and goal in degrees C (null when unknown), inside: the inside temperature as shown, text: the target as shown */
  sync(knob, s) {
    if (!knob) { this.destroy(); this.args = null; return; }
    this.args = [knob, s]; this.knob = knob; this.num = knob.querySelector(".kt"); this.icon = knob.querySelector(":scope > svg.i");
    const T = performance.now(), woke = s.on && this.on === false, quiet = this.still() || document.hidden;
    if (s.on) {
      if (this.on !== true) { this.reset(); this.start = woke && !quiet ? T : -Infinity; this.cur = s.now; }
      this.target(s, woke, quiet, T);
    } else if (this.on && !quiet && this.cv) this.end = T;
    else if (!this.end) this.drop();
    this.on = !!s.on;
    if (this.on) this.end = 0;
    if (!this.on && !this.end) return;
    this.canvas(); if (this.cv.parentNode !== knob) knob.prepend(this.cv); if (this.on && !this.end) this.number(T);
    /* the canvas keeps its picture when it moves to the new button: it is drawn again only when something is different */
    const key = [this.warm, this.known, this.near, this.goal, this.want, knob.closest("ha-card")?.dataset.scheme].join();
    if (key !== this.key || this.moving(T)) { this.key = key; this.light(T); this.kick(); }
  }
  target(s, woke, quiet, T) {
    if (s.goal === null) { this.goal = this.want = this.cur = this.text = this.roll = null; this.known = this.near = false; return; } /* the light alone, without a number */
    const first = this.goal === null;
    /* the side is kept near the target, so that half a degree past it does not turn cooling into heating */
    if (s.now !== null) { const gap = s.goal - s.now; if (Math.abs(gap) >= 2 || (first && gap)) this.warm = gap > 0; }
    else if (first) this.warm = s.goal >= 24;
    if (this.text !== null ? this.text !== s.text : woke && s.now !== null) this.run(this.text === null ? s.inside : parseFloat(String(this.text).replace(",", ".")), s.text, woke, quiet, T);
    this.text = s.text; this.goal = s.goal; this.known = s.now !== null; this.want = s.now;
    if (this.want === null || this.cur === null || quiet) this.cur = this.want;
    const gap = this.known ? Math.abs(s.now - s.goal) : Infinity;
    if (gap <= .5 && !this.near) { this.near = true; this.rest = first || quiet ? -Infinity : null; } /* null: as soon as the light has closed */
    else if (gap > 1) this.near = false;
  }
  /* the numbers between, whole degrees, and the target as the card writes it */
  run(from, text, woke, quiet, T) {
    const to = parseFloat(String(text).replace(",", ".")), a = Math.round(from), up = to > a, list = [];
    this.roll = null; if (quiet || !Number.isFinite(a) || !Number.isFinite(to) || a === to) return;
    for (let x = a; up ? x < to : x > to; x += up ? 1 : -1) list.push(String(x));
    list.push(text); this.roll = { list: list.slice(-60), up, at: T, ms: woke ? GLOW_WAKE : 900 };
  }
  canvas() {
    if (this.cv) return;
    const cv = this.cv = document.createElement("canvas"); cv.className = "kg"; cv.setAttribute("aria-hidden", "true");
    if (typeof ResizeObserver === "function") { this.ro = new ResizeObserver((l) => { const w = l[l.length - 1].contentRect.width; if (w && w !== this.width) { this.width = w; this.light(performance.now()); } }); this.ro.observe(cv); }
    if (typeof IntersectionObserver === "function") { this.io = new IntersectionObserver((l) => { this.seen = l[l.length - 1].isIntersecting; this.turn(); this.kick(); }); this.io.observe(cv); }
    this.onVis = () => { this.turn(); this.kick(); }; document.addEventListener("visibilitychange", this.onVis);
    if (typeof cv.animate === "function") { this.spin = cv.animate([{ transform: "rotate(-7deg)" }, { transform: "rotate(7deg)" }], { duration: 9000, iterations: Infinity, direction: "alternate", easing: "ease-in-out" }); this.turn(); }
  }
  turn() { if (this.spin) { if (this.seen && !document.hidden && !this.still()) this.spin.play(); else this.spin.pause(); } }
  drop() {
    cancelAnimationFrame(this.raf); this.raf = 0; this.end = 0; if (!this.cv) return;
    this.ro?.disconnect(); this.io?.disconnect(); this.spin?.cancel(); document.removeEventListener("visibilitychange", this.onVis);
    this.cv.remove(); this.cv = this.ro = this.io = this.spin = this.key = null; this.width = 0; this.seen = true;
  }
  /* the card left the page or shows another design: what comes next is not a start */
  destroy() {
    if (this.roll) { this.roll.at = -Infinity; this.start = -Infinity; this.number(0); }
    this.drop(); this.reset(); this.on = null; this.knob = this.num = this.icon = null;
  }
  /* the card is in the page again, before its next reading */
  back() { if (this.args && this.on === null && this.args[0].isConnected) this.sync(...this.args); }
  moving(T) { return this.end > 0 || T - this.start < GLOW_WAKE || !!this.roll || (this.cur !== null && this.want !== null && this.cur !== this.want) || (this.near && (this.rest === null || T - this.rest < GLOW_REST)); }
  kick() { if (!this.raf && this.cv?.isConnected && this.seen && !document.hidden && this.moving(performance.now())) { this.last = 0; this.raf = requestAnimationFrame((t) => this.frame(t)); } }
  frame() {
    this.raf = 0; if (!this.cv?.isConnected) return;
    const T = performance.now(), dt = this.last ? T - this.last : 16; this.last = T;
    if (this.cur !== null && this.want !== null) { this.cur = dt > 500 ? this.want : this.cur + (this.want - this.cur) * (1 - Math.exp(-dt * .0034)); if (Math.abs(this.cur - this.want) < .02) this.cur = this.want; }
    if (this.near && this.rest === null && Math.abs(this.cur - this.want) < .25 && T - this.start >= GLOW_WAKE) this.rest = T;
    if (this.end && T - this.end >= GLOW_OUT) { this.drop(); return; }
    this.paint(T);
    if (this.seen && !document.hidden && this.moving(T)) this.raf = requestAnimationFrame((t) => this.frame(t));
  }
  paint(T) { if (this.on && !this.end) this.number(T); this.light(T); }
  number(T) {
    if (!this.num) return;
    const out = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 4), p = T - this.start;
    /* the power sign makes room for the number */
    const m = 1 - Math.pow(1 - Math.min(1, p / 550), 3);
    if (this.icon) this.icon.style.transform = m < 1 ? `translate(-50%,-50%) translate(calc(var(--kd) * ${((1 - m) * .089).toFixed(4)}),calc(var(--kd) * ${((1 - m) * -.223).toFixed(4)})) scale(${(1 + (1 - m) * .78).toFixed(3)})` : "";
    this.num.style.opacity = p < 450 ? String(Math.max(0, (p - 120) / 330)) : "";
    const r = this.roll; if (!r) return;
    const x = out((T - r.at) / r.ms);
    if (x >= 1) { this.roll = null; this.num.classList.remove("run"); this.num.innerHTML = `<b>${esc(r.list[r.list.length - 1])}<i>°</i></b>`; return; }
    const at = x * (r.list.length - 1), i = Math.floor(at), f = at - i, y = (k) => ((r.up ? -1 : 1) * k * GLOW_STEP).toFixed(4);
    this.num.classList.add("run");
    this.num.innerHTML = [[i, -f], [i + 1, 1 - f]].map(([k, v]) => (r.list[k] === undefined ? "" : `<b style="transform:translateY(calc(var(--kd) * ${y(v)}))">${esc(r.list[k])}<i>°</i></b>`)).join("");
  }
  colours() {
    const css = getComputedStyle(this.knob), of = (n) => (css.getPropertyValue(n).match(/\d+/g) || [128, 128, 128]).slice(0, 3).map(Number), c = of(this.warm ? "--pc-heat" : "--ds-info");
    /* on a light card white light cannot be seen: there the line has the full colour */
    return { c, core: this.knob.closest("ha-card")?.dataset.scheme === "light" ? c : c.map((x) => Math.round(x + (255 - x) * .78)) };
  }
  light(T) {
    const cv = this.cv; if (!cv || !this.width) return;
    const px = Math.round(this.width * Math.min(2, window.devicePixelRatio || 1)); if (cv.width !== px) cv.width = cv.height = px;
    const g = cv.getContext("2d"), k = px / GLOW_SIZE, M = GLOW_MID, ease = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }, lerp = (a, b, f) => a + (b - a) * f;
    const p = T - this.start, w = 1 - Math.pow(1 - Math.min(1, p / GLOW_WAKE), 3), set = this.near && this.rest !== null ? T - this.rest : -1;
    const calm = set < 0 ? 0 : ease(400, 2000, set), swell = set < 0 || set > 1500 ? 0 : Math.sin(Math.PI * set / 1500) * Math.exp(-set * .0005);
    const known = this.known && this.cur !== null, d = known ? Math.min(1, Math.abs(this.cur - this.goal) / GLOW_FAR) : 1;
    const half = lerp(.35, known ? lerp(Math.PI * 1.12, .95, Math.pow(d, .7)) : 1.1, w), mid = GLOW_AT - (1 - w) * 2.3;
    const pow = ease(0, 350, p) * lerp(known ? 1 : .5, .62, calm) * (1 + .55 * swell) * (this.end ? 1 - ease(0, GLOW_OUT, T - this.end) : 1);
    const { c, core } = this.colours(), shade = (v, a) => `rgba(${v.join(",")},${Math.min(1, Math.max(0, a)).toFixed(4)})`;
    const fill = (r0, r1, stops) => { const q = g.createRadialGradient(M, M, r0, M, M, r1); for (const [x, a] of stops) q.addColorStop(x, shade(c, a * pow)); g.fillStyle = q; };
    g.setTransform(k, 0, 0, k, 0, 0); g.globalCompositeOperation = "source-over"; g.clearRect(0, 0, GLOW_SIZE, GLOW_SIZE);
    /* behind the button, then a little of it on the button's own edge, then the line itself */
    fill(GLOW_R, 94, [[0, .62], [.08, .42], [.2, .24], [.42, .1], [.7, .03], [1, 0]]); g.beginPath(); g.rect(0, 0, GLOW_SIZE, GLOW_SIZE); g.moveTo(M + GLOW_R, M); g.arc(M, M, GLOW_R, 0, Math.PI * 2); g.fill("evenodd");
    fill(30, 56, [[0, 0], [.5, .035], [.8, .13], [.94, .3], [1, .5]]); g.beginPath(); g.arc(M, M, 56, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(M, M, GLOW_R, 0, Math.PI * 2); g.lineWidth = 2.2; g.strokeStyle = shade(c, .75 * pow); g.stroke(); g.lineWidth = 1.1; g.strokeStyle = shade(core, pow); g.stroke();
    if (!g.createConicGradient) return; /* iOS before 16.1: the whole ring */
    const mask = g.createConicGradient(mid + Math.PI, M, M);
    for (let i = 0; i <= 72; i++) { const x = Math.abs(i / 72 - .5) * Math.PI * 2 / half; mask.addColorStop(i / 72, shade(core, Math.max(x >= 1 ? 0 : Math.pow(Math.cos(x * Math.PI / 2), 1.5), calm * .8))); }
    g.globalCompositeOperation = "destination-in"; g.fillStyle = mask; g.fillRect(0, 0, GLOW_SIZE, GLOW_SIZE);
  }
}
