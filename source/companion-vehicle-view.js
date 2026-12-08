/* Vehicle Visualization — pure presentation geometry and window animation math (Part 8C).
   Stateless: no card access, no DOM except the reveal gate's own box and images, no commands, no requests.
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
