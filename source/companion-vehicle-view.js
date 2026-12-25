/* Vehicle Visualization — pure presentation geometry and window animation math (Part 8C).
   Stateless: no card access, no DOM except the box it is given (reveal gate, lamp beat), no commands, no requests.
   The card keeps layer lists (_isoLayers/_topLayers), image loading and retry (_lazyOn/_watchLayerImage), hero routing (_heroCv), mirroring,
   lights and the render signature; it owns the window state (_winS) and the frame handle (_winRaf) and calls these helpers.
   Approved geometry: never change these numbers, the clip formula or the glide rules to ease a refactor (AGENTS.md, vehicle asset freeze). */
const WIN_SPEED = 100 / 1600; // how fast the drawn window glass moves: the real windows travel fully in about 1.5 s (measured from the opening sensor history)
const WIN_REAR_TRAVEL = 0.64; // the rear glass does not go all the way down: at 100% about 64% of it is gone
/* Window openings in the 3/4 view: per window and door state (c = door closed, o = door open), 21 columns of [x, top y, bottom y] of the glass in layer coordinates (750×500). A window that is open by a share is cut along these: the lowered glass stays in the lower part, the opening at the top is red. */
const WIN_ISO = {"front_left":{"c":[[433,180,189],[437,175,201],[441,169,200],[445,163,199],[449,158,198],[453,154,198],[457,150,197],[461,146,196],[465,144,195],[469,142,195],[472,140,194],[476,139,194],[480,138,193],[484,137,192],[488,136,191],[492,136,191],[496,135,190],[500,135,189],[504,137,188],[508,157,188],[512,186,187]],"o":[[460,181,182],[467,177,183],[474,172,197],[481,167,197],[489,162,197],[496,158,197],[503,154,196],[510,151,196],[517,147,195],[524,145,195],[532,142,194],[539,140,194],[546,138,193],[553,137,193],[560,136,192],[567,134,191],[574,134,191],[582,132,190],[589,132,178],[596,131,154],[603,130,132]]},"front_right":{"c":[[267,178,178],[272,169,187],[277,165,186],[282,161,185],[287,158,184],[292,154,183],[297,151,183],[302,148,182],[307,145,181],[312,142,180],[317,140,180],[322,138,179],[327,136,178],[332,134,177],[337,133,177],[342,132,176],[347,131,167],[352,130,156],[357,129,147],[362,129,138],[367,128,130]],"o":[[204,162,166],[206,153,167],[208,145,167],[210,138,167],[212,132,167],[214,126,167],[216,121,166],[218,117,166],[220,119,166],[222,120,166],[224,121,166],[225,122,167],[227,123,168],[229,125,170],[231,127,173],[233,129,182],[235,132,183],[237,138,185],[239,145,181],[241,156,170],[243,166,168]]},"rear_left":{"c":[[510,134,135],[514,134,146],[517,133,155],[521,133,173],[524,133,185],[528,133,184],[532,133,184],[535,133,183],[539,133,182],[542,133,182],[546,133,181],[550,133,180],[553,133,180],[557,134,179],[560,134,178],[564,135,177],[568,141,176],[571,147,175],[575,155,174],[578,162,172],[582,170,170]],"o":[[539,185,185],[545,146,184],[550,133,183],[556,132,183],[562,132,183],[568,132,182],[574,131,182],[579,131,181],[585,130,180],[591,131,180],[596,130,179],[602,130,178],[608,130,178],[614,130,177],[620,130,176],[625,130,175],[631,130,174],[637,131,173],[642,131,172],[648,148,171],[654,169,170]]},"rear_right":{"c":[[357,173,175],[361,162,174],[364,154,174],[368,144,173],[372,136,173],[376,129,172],[380,128,172],[383,127,171],[387,127,171],[391,127,170],[394,127,169],[398,127,169],[402,127,168],[406,127,167],[410,127,166],[413,127,165],[417,127,164],[421,128,164],[424,128,163],[428,129,156],[432,129,135]],"o":[[315,152,154],[317,148,156],[320,142,158],[322,138,160],[325,132,162],[327,129,163],[330,124,165],[332,121,166],[335,121,168],[337,121,169],[340,122,170],[342,122,171],[344,122,172],[347,123,174],[349,123,168],[352,124,158],[354,124,152],[357,125,144],[359,126,139],[362,126,132],[364,127,128]]}};

/* Clip of a window layer at a given opening share f (0–1): "open" keeps the band that is open (top), "glass" keeps the glass that is left (bottom).
   The glass keeps its exact shape and slides straight down: the dark glass is the window shape moved down by the same distance everywhere, so below the moved top edge the glass is as it was. What the glass leaves free (also along the pillars) is the red opening. */
function vehicleWinClip(pts, f, p, sd, part) {
  const hm = Math.max(...pts.map((q) => q[2] - q[1])), d = f * hm;
  /* Far rear window: the glass slides down along its front edge, so the opening appears at the back and not as a sliver at the front */
  let s = 0;
  if (p === "rear" && sd === "right") { const mn = Math.min(...pts.map((q) => q[1])), j = pts.findIndex((q) => q[1] <= mn + 2); if (j > 0 && pts[0][1] > pts[j][1]) s = (pts[j][0] - pts[0][0]) / (pts[0][1] - pts[j][1]) * d; }
  const pc = (x, y) => `${(x / 7.5).toFixed(2)}% ${(y / 5).toFixed(2)}%`, n = pts.length;
  const cut = pts.map(([x, t]) => pc(x - s, Math.min(500, t + d))), top = pts.map(([x]) => pc(x, 0));
  return part === "open" ? `polygon(${[...top, pc(pts[n - 1][0], 500), pc(pts[n - 1][0] - s, 500), ...cut.slice().reverse()].join(",")})` : `polygon(${[...cut, pc(pts[n - 1][0] - s, 500), pc(pts[0][0] - s, 500)].join(",")})`;
}
/* Top view (750x750, car facing up): the roof-side edge of the left windows. A window that is open by a share shows its red from this
   edge outwards, up to WIN_TOP_TRAVEL units; the right side is the same line mirrored. Fully open is the whole layer, without a clip. */
const WIN_TOP = { front: [[272, 292], [274, 300], [279, 320], [286, 350], [290, 380], [293, 428]], rear: [[293, 430], [293, 540]] }, WIN_TOP_TRAVEL = 21;
function vehicleWinTopClip(p, sd, f) {
  if (f >= 1) return "";
  const at = ([x, y], dx) => `${((sd === "left" ? x + dx : 749 - x - dx) / 7.5).toFixed(2)}% ${(y / 7.5).toFixed(2)}%`, pts = WIN_TOP[p];
  return `polygon(${[...pts.map((q) => at(q, -WIN_TOP_TRAVEL * f)), ...pts.slice().reverse().map((q) => at(q, 3))].join(",")})`;
}
/* Queue a new sensor value for one window ({cur, raw, q}). A new value in the direction it is already going just moves the goal further; a value the other way waits until the move in progress is finished.
   Returns true when the card should run a frame (false with reduced motion: the glass jumps). */
function vehicleWinQueue(w, raw, reduced) {
  if (reduced) { w.cur = raw; w.q = []; return false; }
  if (!w.q.length) { if (w.cur !== raw) w.q.push(raw); }
  else {
    const last = w.q[w.q.length - 1], prev = w.q.length > 1 ? w.q[w.q.length - 2] : w.cur, dir = Math.sign(last - prev);
    if (dir !== 0 && Math.sign(raw - last) === dir) w.q[w.q.length - 1] = raw; else w.q.push(raw);
    if (w.q.length > 6) w.q.splice(1, w.q.length - 6);
  }
  return true;
}
/* Advance every window by dt ms at WIN_SPEED; returns true while any window still moves. */
function vehicleWinAdvance(states, dt) {
  let moving = false;
  for (const w of Object.values(states || {})) {
    let room = dt * WIN_SPEED;
    while (w.q.length && room > 0) {
      const goal = w.q[0], far = goal - w.cur;
      if (Math.abs(far) <= room) { w.cur = goal; room -= Math.abs(far); w.q.shift(); } else { w.cur += Math.sign(far) * room; room = 0; }
    }
    if (w.q.length) moving = true;
  }
  return moving;
}
/* The car is stacked from many layers. After a (re)build it stays hidden until every layer needed right now has arrived, then fades in once,
   so it never shows half painted (a dark ghost). After 6 s it appears anyway, so a slow or failed layer can never hide it for good. */
function vehicleCvGate(box, imgs) {
  const need = imgs.filter((im) => im._on);
  const done = () => need.every((im) => im.complete && im.naturalWidth > 0);
  if (done()) { box.classList.remove("cv-loading"); return; }
  box.classList.add("cv-loading");
  let timer = null;
  const reveal = () => { clearTimeout(timer); box.classList.remove("cv-loading"); need.forEach((im) => im.removeEventListener("load", check)); };
  const check = () => { if (done()) reveal(); };
  need.forEach((im) => im.addEventListener("load", check));
  timer = setTimeout(reveal, 6000);
}
/* Lamps drawn in code around the pictures. Every element with data-l stands for one lamp state and is shown by the class "on"
   (vehicleLampSync), so nothing is drawn again when a lamp changes. Colours: --lamp-* in card-vehicle.css. No blur filters: soft
   edges are gradients and layered strokes, which phones draw once. */
const lampGrad = (id, cls, stops, at = "") => `<radialGradient id="${id}"${at}>${stops.map(([o, a]) => `<stop class="${cls}" offset="${o}" stop-opacity="${a}"/>`).join("")}</radialGradient>`;
/* a beam on the floor: a circle seen in perspective with its light source on the edge, so it leaves the lamp and fades out on every side. m = the circle's matrix, a = brightness */
const lampBeam = (id, m, a, f = -.7) => lampGrad(id, "lw", [[0, a], [.2, a * .72], [.42, a * .4], [.64, a * .16], [.84, a * .04], [1, 0]].map(([o, v]) => [o, +v.toFixed(3)]), ` gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" fx="${f}" fy="0" gradientTransform="matrix(${m})"`);
const lampGlow = (cx, cy, rx, ry, id, o = 1) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#${id})"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const lampLine = (d, cls, w) => [[w + 9, .09], [w + 5.5, .15], [w + 2.6, .3], [w, 1]].map(([s, o]) => `<path class="${cls}" d="${d}" stroke-width="${s}" stroke-opacity="${o}"/>`).join("");
const lampSvg = (h, html) => `<svg class="lmp" viewBox="0 0 750 ${h}" aria-hidden="true">${html}</svg>`;
const lampG = (l, html, cls = "") => `<g data-l="${l}"${cls ? ` class="${cls}"` : ""}>${html}</g>`;
/* Which of them are lit. pos/low/high/fog/left/right = the lamps that report "on"; an open tailgate or front door carries its lamps with it. */
function vehicleLampTokens({ pos, low, high, fog, left, right, trunk, doorL, doorR, rearL }) {
  const beam = low || high, tail = pos || beam, s = new Set(), put = (on, ...k) => { if (on) for (const x of k) s.add(x); };
  put(beam, "beam"); put(high, "high"); put(pos && !beam, "pos"); put(tail, "tail", trunk ? "bar-open" : "bar"); put(fog, "fog"); put(fog && !trunk, "fog-lamp");
  put(tail && !trunk && !rearL, "corner"); /* the near tail lamp of the 3/4 view: it leaves with the tailgate and lies behind an open rear door */
  put(tail && !left, "white-left"); put(tail && !right, "white-right"); /* the white line gives way to the signal on its side */
  put(left, "left", doorL ? "mirror-left-open" : "mirror-left"); put(right, "right", doorR ? "mirror-right-open" : "mirror-right");
  return s;
}
function vehicleLampSync(box, lit) { for (const g of box.querySelectorAll(".lmp [data-l]")) g.classList.toggle("on", lit.has(g.dataset.l)); }
/* Top view (750x750, car facing up): "back" = light on the floor behind the car's pictures, "front" = the lamps themselves over them. The right side is the left one mirrored. */
function vehicleTopLamps(part) {
  const other = (html) => `<g transform="translate(749 0) scale(-1 1)">${html}</g>`, both = (html) => html + other(html), sides = (l, html, cls) => lampG(l.replace("*", "left"), html, cls) + lampG(l.replace("*", "right"), other(html), cls);
  if (part === "back") return lampSvg(750, `<defs>${lampGrad("lmt-r", "lr", [[0, .85], [.45, .3], [1, 0]])}${lampGrad("lmt-a", "la", [[0, .9], [.45, .34], [1, 0]])}${lampGrad("lmt-w", "lw", [[0, .6], [1, 0]])}${lampBeam("lmt-b", "-4 -128 72 0 280 8", .8, -.84)}${lampBeam("lmt-h", "-5 -190 84 0 279 -44", .8, -.84)}</defs>`
    + lampG("tail", lampGlow(374.5, 690, 130, 34, "lmt-r", .8)) + lampG("fog", lampGlow(374.5, 692, 130, 50, "lmt-r", .5) + lampGlow(300, 700, 70, 56, "lmt-r"))
    + lampG("pos", both(lampGlow(276, 104, 46, 34, "lmt-w")))
    + lampG("beam", both('<rect x="60" y="-150" width="400" height="330" fill="url(#lmt-b)"/>')) + lampG("high", both('<rect x="60" y="-260" width="400" height="440" fill="url(#lmt-h)"/>'))
    + sides("*", lampGlow(246, 128, 44, 52, "lmt-a") + lampGlow(256, 668, 46, 46, "lmt-a"), "sg"));
  const front = "M306 102 Q284 115 270 129 Q262 138 261.5 152", corner = "M265 651 Q273 662 288 669.5";
  return lampSvg(750, lampG("bar", lampLine("M265 651 Q273 662 290 670.5 Q322 680.5 374.5 681.5 Q427 680.5 459 670.5 Q476 662 484 651", "lr", 3)) + lampG("bar-open", both(lampLine(corner, "lr", 3)) + lampLine("M295 671.5 Q335 674 374.5 674 Q414 674 454 671.5", "lr", 3))
    + lampG("fog-lamp", lampLine("M288 675 Q302 680 320 682.5", "lr", 5)) + sides("white-*", lampLine(front, "lw", 3))
    + sides("*", lampLine(front, "la", 3.6) + lampLine(corner, "la", 4), "sg") + sides("mirror-*", lampLine("M236.5 315 Q239.5 305 250 299.5", "la", 3), "sg") + sides("mirror-*-open", lampLine("M211.5 270.5 Q222 265.5 231.5 271.5", "la", 3), "sg"));
}
/* 3/4 view (750x500): light on the floor in front of the car and a little red behind it ("back", behind the car's pictures, so never on
   the bodywork) and the edge of the tail lamp ("front"). The matrices are floor circles seen by the picture's own camera. */
function vehicleIsoLamps(part) {
  if (part === "front") return lampSvg(500, lampG("corner", lampLine("M650.8 179 Q653 190 653.2 201", "lr", 1.6)));
  const floor = (id) => `<rect x="-600" y="300" width="1040" height="300" fill="url(#${id})"/>`, pool = (m, id, o) => `<circle r="1" transform="matrix(${m})" fill="url(#${id})" opacity="${o}"/>`;
  return lampSvg(500, `<defs>${lampGrad("lmi-r", "lr", [[0, .7], [.4, .24], [1, 0]])}${lampGrad("lmi-p", "lw", [[0, .3], [.45, .12], [1, 0]])}${lampBeam("lmi-n", "-225 49 150 34 62 432", 1)}${lampBeam("lmi-f", "-222 41 128 29 -92 402", 1)}${lampBeam("lmi-hn", "-372 80 176 42 -40 456", 1)}${lampBeam("lmi-hf", "-362 66 150 36 -184 421", 1)}</defs>`
    + lampG("tail", pool("-52 10 93 11 660 292", "lmi-r", .55)) + lampG("corner", lampGlow(655, 190, 24, 20, "lmi-r", .7))
    + lampG("pos", pool("-82 16 122 24 107 398", "lmi-p", 1))
    + lampG("beam", floor("lmi-n") + floor("lmi-f")) + lampG("high", floor("lmi-hn") + floor("lmi-hf")));
}
/* The welcome light of the 3/4 view, played once by the class "hello" (card-vehicle.css); mask = the style that cuts the headlight line out. */
function vehicleHello(part, mask) {
  if (part === "back") return `<svg class="hlo" viewBox="0 0 750 500" aria-hidden="true"><defs>${lampGrad("lmh-p", "lw", [[0, .95], [.5, .4], [1, 0]])}${lampGrad("lmh-r", "lr", [[0, .7], [.4, .24], [1, 0]])}</defs><g transform="translate(506 378) rotate(-12)"><g class="hp">${lampGlow(0, 0, 170, 30, "lmh-p")}</g></g><g class="hl">${lampGlow(655, 190, 28, 22, "lmh-r")}${lampGlow(190, 368, 140, 22, "lmh-p", .5)}</g></svg>`;
  return `<div class="hlo hw" style="${mask}"></div><svg class="hlo" viewBox="0 0 750 500" aria-hidden="true"><g class="hl">${lampLine("M129 224.8 L125.9 236.3", "lw", 1.8)}</g></svg>`;
}
/* The same welcome from above: the light on the floor at both front doors, the headlights and a little red behind. */
function vehicleTopHello(part) {
  const both = (html) => `${html}<g transform="translate(749 0) scale(-1 1)">${html}</g>`;
  if (part === "back") return `<svg class="hlo" viewBox="0 0 750 750" aria-hidden="true"><defs>${lampGrad("lmq-p", "lw", [[0, .95], [.5, .4], [1, 0]])}${lampGrad("lmq-r", "lr", [[0, .7], [.4, .24], [1, 0]])}</defs>${both(`<g transform="translate(222 372)"><g class="hp">${lampGlow(0, 0, 62, 104, "lmq-p")}</g></g>`)}<g class="hl">${both(lampGlow(276, 104, 60, 46, "lmq-p", .7))}${lampGlow(374.5, 690, 130, 34, "lmq-r")}</g></svg>`;
  return `<svg class="hlo" viewBox="0 0 750 750" aria-hidden="true"><g class="hl">${both(lampLine("M306 102 Q284 115 270 129 Q262 138 261.5 152", "lw", 3))}</g></svg>`;
}
/* Every lamp that blinks shares one start time: a lamp that joins later (hazards, a mirror behind an open door) blinks with the others.
   False while the card is paused (off screen, or a window is open): a paused animation must not be started from here. */
function vehicleSigBeat(box) {
  const an = [...box.querySelectorAll(".trn g.on, .amb.on, .lmp .sg.on")].flatMap((e) => (e.getAnimations ? e.getAnimations() : [])).filter((a) => a.animationName === "ds-trn");
  if (an.some((a) => a.playState === "paused")) return false;
  if (an.length < 2) return true;
  const t = an.map((a) => a.startTime).filter((x) => x != null), s = t.length ? Math.min(...t) : document.timeline.currentTime;
  for (const a of an) if (a.startTime !== s) a.startTime = s;
  return true;
}
