/* ───────────────────────── Data ───────────────────────── */
/* Charging effect: coordinates on the 500×278 photos (cable from the socket to the charge port) */
const CHG_PTS = [[500, 248], [480, 246], [440, 243], [400, 241], [376, 237], [367, 231], [370, 226], [390, 222], [430, 220], [470, 217], [486, 213], [486, 209], [470, 205], [454, 201], [442, 190], [434, 168], [430, 146], [424, 126], [417, 115]];
const CHG_PORT = [399, 117];
const smoothPath = (p) => {
  let d = `M${p[0][0]} ${p[0][1]}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] || p[i], b = p[i], c = p[i + 1], e = p[i + 2] || c;
    d += `C${(b[0] + (c[0] - a[0]) / 6).toFixed(1)} ${(b[1] + (c[1] - a[1]) / 6).toFixed(1)} ${(c[0] - (e[0] - b[0]) / 6).toFixed(1)} ${(c[1] - (e[1] - b[1]) / 6).toFixed(1)} ${c[0]} ${c[1]}`;
  }
  return d;
};
const CHG_D = smoothPath(CHG_PTS);
/* Car View charging view (750×500, dec_deepal vista_carga): cable from the ground to the plug, and the port position */
const FAR_ALERT = 0.55; // opacity of the red on the windows of the far side
const CARGA_PTS = [[705, 370], [677, 365], [640, 359], [613, 353], [597, 347], [588, 338], [583, 325], [580, 310], [578, 295], [576, 278], [574, 262], [572, 248], [570, 238]];
const CARGA_PORT = [566, 236];
/* Door handles that light up amber when the vehicle is unlocked: [door, x, y, angle] in layer coordinates (3/4: 750×500, visible side only; top view: 750×750, all 4 doors) */
const HDL_ISO = [["front_left", 505, 207, -12], ["rear_left", 577, 191.5, -12]];
const HDL_TOP = [["front_left", 266, 395], ["rear_left", 266, 515], ["front_right", 484, 395], ["rear_right", 484, 515]];
/* Turn signals (3/4 view, layer coordinates 750×500): the far-side corner lamp (a small line with a little haze), the left mirror (moves when the front left door is open) and the far-side mirror (only visible when the front right door is open). The white daylight line (position lamp) flashes through the .amb mask layer, the rear lamp glow is drawn behind the car. d = path, dOpen = path with the door open, door = sensor that moves the strip, show = sensor that must be on for the strip to be visible, haze = soft glow around the strip */
const TURN_ISO = [
  { k: "right", d: "M129 224.8 L125.9 236.3", w: 1.8, haze: '<ellipse cx="127.4" cy="230.5" rx="5.5" ry="10" fill="rgb(255,160,40)" fill-opacity=".38" transform="rotate(15 127.4 230.5)" style="filter:blur(2.6px)"/>' },
  { k: "left", d: "M455 196 L483 193.5", dOpen: "M448 199.6 L464 198.2", door: "binary_sensor.front_left_door", w: 2 },
  { k: "right", d: "M202.5 180.8 L214 182.8", show: "binary_sensor.front_right_door", w: 2 },
];
const CARGA_D = smoothPath(CARGA_PTS);
