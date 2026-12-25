/* Top view background: a road seen from above, by day or by night, running the way the car faces (left). Fixed artwork.
   viewBox units: the card width is 1000 and the centre of the car is (500, 410), so the lines and lamps stay on the car
   at every hero size. The drawing runs far past the viewBox to fill taller heroes; the hero clips it.
   One lane: a solid road-edge line on the driver's right (top), a dashed lane line on the left (right-hand traffic). */
const roadSvg = (ph) => {
  const night = ph === "road-night";
  const C = night
    ? { ground: "#0b0f14", trees: ["#0f1a15", "#132019", "#0f1a15"], shoulder: "#1d2128", road: "#1d2128", line: .6, grain: .05 }
    : { ground: "#3d5a34", trees: ["#2f4a2a", "#4a6b3b", "#385630"], shoulder: "#6d665a", road: "#4a4e55", line: .85, grain: .1 };
  /* evenly scattered, the same on every paint (no random numbers) */
  const dots = (n, size, make) => Array.from({ length: n }, (_, i) => make(Math.round(i * .7548776662 % 1 * size), Math.round(i * .5698402909 % 1 * size), i)).join("");
  /* a crown that crosses a tile edge is drawn again on the other side, so the repeated tile never cuts it */
  const trees = dots(44, 220, (x, y, i) => [-220, 0, 220].flatMap((dx) => [-220, 0, 220].map((dy) => [x + dx, y + dy])).filter(([a, b]) => a > -33 && a < 253 && b > -33 && b < 253)
    .map(([a, b]) => `<circle cx="${a}" cy="${b}" r="${14 + i * 7 % 19}" fill="${C.trees[i % 3]}"/>`).join(""));
  const grain = dots(40, 200, (x, y, i) => `<circle cx="${x}" cy="${y}" r="${1 + (i % 3) * .5}" fill="${i % 2 ? "#fff" : "#000"}" opacity="${i % 2 ? C.grain : .16}"/>`);
  const dashes = Array.from({ length: 16 }, (_, i) => `<rect x="${i * 200 - 1030}" y="648" width="100" height="10" rx="2"/>`).join("");
  const beam = (y, d) => `<path d="M175 ${y - 20}C90 ${y - 38} 20 ${y - 70 + d} -60 ${y - 95 + d}V${y + 95 + d}C20 ${y + 70 + d} 90 ${y + 38} 175 ${y + 20}Z" fill="url(#rd-beam)"/>`;
  const tail = (y) => `<ellipse cx="900" cy="${y}" rx="105" ry="55" fill="url(#rd-tail)"/>`;
  /* SVG blur filters, not CSS filter: Safari does not apply CSS filter to elements inside an SVG */
  const lamps = night ? `<ellipse cx="560" cy="410" rx="420" ry="300" fill="url(#rd-amb)"/><g class="rd-h" filter="url(#rd-b1)">${beam(298, -8)}${beam(522, 8)}</g><g class="rd-t" filter="url(#rd-b2)">${tail(304)}${tail(516)}</g>` : "";
  const defs = night ? `<linearGradient id="rd-beam" gradientUnits="userSpaceOnUse" x1="175" x2="-20" y1="0" y2="0"><stop offset="0" stop-color="#fff4cc" stop-opacity=".9"/><stop offset=".45" stop-color="#fff1c0" stop-opacity=".35"/><stop offset="1" stop-color="#fff1c0" stop-opacity="0"/></linearGradient>
<radialGradient id="rd-tail"><stop offset="0" stop-color="#ff3b30" stop-opacity=".95"/><stop offset=".4" stop-color="#ff3b30" stop-opacity=".4"/><stop offset="1" stop-color="#ff3b30" stop-opacity="0"/></radialGradient>
<radialGradient id="rd-amb"><stop offset="0" stop-color="#8fa7d6" stop-opacity=".3"/><stop offset="1" stop-color="#8fa7d6" stop-opacity="0"/></radialGradient>
<filter id="rd-b1" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6"/></filter><filter id="rd-b2" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="18"/></filter>` : "";
  return `<svg class="road" viewBox="0 20 1000 780" aria-hidden="true"><defs><pattern id="rd-trees" width="220" height="220" patternUnits="userSpaceOnUse">${trees}</pattern><pattern id="rd-grain" width="200" height="200" patternUnits="userSpaceOnUse">${grain}</pattern>${defs}</defs>
<rect x="-1000" y="-1500" width="3000" height="1650" fill="${C.ground}"/><rect x="-1000" y="-1500" width="3000" height="1650" fill="url(#rd-trees)"/>
<rect x="-1000" y="150" width="3000" height="1650" fill="${C.shoulder}"/><rect x="-1000" y="172" width="3000" height="1628" fill="${C.road}"/><rect x="-1000" y="172" width="3000" height="1628" fill="url(#rd-grain)"/>
<g fill="#e8e6df" opacity="${C.line}"><rect x="-1000" y="186" width="3000" height="10"/>${dashes}</g>${lamps}</svg>`;
};


/* Top view, car parked: the owner's floor picture with a marked bay, and with the cable connected the wall charger.
   Picture units (1131 x 864): the middle of the bay is the middle of the car. The floor is mirrored strip by strip past
   the picture, so taller heroes have no gap. The car faces left; the charge port is on the passenger side at the back (top). */
const BAY_BOX = '<svg class="bay" viewBox="0 99 1131 864" aria-hidden="true">';
const bayScene = (floor) => {
  const img = `<image href="${floor}" width="1131" height="864"/>`;
  const strip = (at, from, h, flip) => `<g${flip ? ` transform="translate(0 ${2 * at + h}) scale(1 -1)"` : ""}><svg y="${at}" width="1131" height="${h}" viewBox="0 ${from} 1131 ${h}">${img}</svg></g>`;
  const extra = [0, 1, 2, 3].map((k) => strip(-190 * (k + 1), 0, 190, k % 2 === 0) + strip(864 + 110 * k, 754, 110, k % 2 === 0)).join("");
  return `${BAY_BOX}<rect x="-1500" y="-1500" width="4000" height="4000" fill="#77746f"/>${extra}${img}</svg>`;
};
/* drawn above the car: the charger on the wall, the cable and the plug, its tip hidden under the edge of the body */
const bayPlug = (charger, plug) => {
  const cable = "M645 260C645 325 720 312 785 285S890 262 890 329";
  /* cable flow while charging (same timing as the 3/4 scene), shown by data-fx on the hero; under the charger and the plug */
  const flow = ["br", "brc", "c c1", "c c2", "c c3", "c c4"].map((k) => `<path class="${k}" pathLength="868" d="${cable}"/>`).join("");
  return `${BAY_BOX}<defs><filter id="by-soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="4"/></filter><filter id="by-drop" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="2" dy="3" stdDeviation="2" flood-color="#000" flood-opacity=".6"/></filter><radialGradient id="by-port"><stop offset="0" stop-color="#000" stop-opacity=".85"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient><clipPath id="by-edge"><path d="M840 0H940V372Q890 366 840 372Z"/></clipPath></defs>
<path d="${cable}" transform="translate(5 7)" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="10" filter="url(#by-soft)"/><path d="${cable}" fill="none" stroke="#17181a" stroke-width="5.5" stroke-linecap="round"/><path d="${cable}" transform="translate(-1 -.6)" fill="none" stroke="#5a5d62" stroke-width="1.5"/>
<g class="by-flow">${flow}</g>
<image href="${charger}" x="585" y="185" width="190" height="78"/><ellipse cx="890" cy="371" rx="14" ry="5" fill="url(#by-port)"/>
<g clip-path="url(#by-edge)"><g filter="url(#by-drop)"><image href="${plug}" width="106" height="40" transform="translate(890 384) rotate(-90) scale(.62) translate(-8 -20)"/></g></g></svg>`;
};
