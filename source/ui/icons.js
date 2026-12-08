/* ───────────────────────── Icons ─────────────────────────
 * Design language: thin 1.6 lines, round caps, 24×24 grid, with one
 * "accented" surface (class a) as in manufacturer apps. The shapes
 * take cues from the S05: sloping roof (fastback), thin light bar on the front,
 * rounded door opening. k = filled shape, a = accented surface. */
const BLADE = '<path d="M12 10.4C11.5 6.4 13.3 3.9 15.8 4.4 17.3 4.8 16.9 7.7 13.8 10.7"/>';
const FAN = `${BLADE}<g transform="rotate(120 12 12)">${BLADE}</g><g transform="rotate(240 12 12)">${BLADE}</g><circle cx="12" cy="12" r="1.4" class="k"/>`;
const SEAT = '<path class="k" fill-rule="evenodd" d="M4.6 5.2C4.1 3.3 5.2 1.7 7 1.7c1.7 0 2.8 1.3 2.5 2.9l1.7 7.1c1.2.5 2 .6 3 .6h4.4c1.6 0 2.9 1.2 2.9 2.8 0 1.4-1.1 2.5-2.5 2.5H9.7c-1.2 0-2.2-.8-2.5-1.9zM5.74 5.53L8.04 13.93C8.3 14.45 9.1 14.73 10.2 14.73L18.5 14.73L18.5 15.68L10.2 15.68C9.5 15.68 9.1 14.8 8.96 13.68L6.66 5.28Z"/><path class="k" d="M7.6 19.3h12.4a.9.9 0 0 1 0 1.8H7.6a.9.9 0 0 1 0-1.8z"/>';
const ICONS = {
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  plan: "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/>",
  nolimit: '<path d="M12 12c-1.8-2.6-3.4-4-5.2-4a4 4 0 0 0 0 8c1.8 0 3.4-1.4 5.2-4zm0 0c1.8 2.6 3.4 4 5.2 4a4 4 0 0 0 0-8c-1.8 0-3.4 1.4-5.2 4z"/>',
  poweron: "<path d=\"M12 3v9M7 5.5a8 8 0 1 0 10 0\"/><circle class=\"k\" cx=\"19\" cy=\"19\" r=\"3\"/>",
  poweroff: "<path d=\"M12 3v9M7 5.5a8 8 0 1 0 10 0M3 3l18 18\"/>",
  wallbox: "<rect x=\"5\" y=\"3\" width=\"12\" height=\"18\" rx=\"2\"/><path d=\"M17 8h2l2 2v7a2 2 0 0 1-4 0M8 18h6\"/><path class=\"a\" d=\"M12 6 8 12h3l-1 4 5-7h-3z\"/>",
  solar: "<path d=\"M5 13h14l2 8H3zM9 13l-1 8M15 13l1 8M4 17h16M12 2v2M4 5l2 2M20 5l-2 2\"/><path class=\"a\" d=\"M8 10a4 4 0 0 1 8 0z\"/>",
  garage: "<path d=\"m2 10 10-7 10 7M4 9v12h16V9M7 21V11h10v10M7 14h10M7 17h10\"/>",
  trip: "<circle cx=\"6\" cy=\"5\" r=\"2\"/><circle cx=\"18\" cy=\"19\" r=\"2\"/><path d=\"M8 5h8a4 4 0 0 1 0 8H8a3 3 0 0 0 0 6h8\"/>",
  pin: "<path d=\"M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0z\"/><circle class=\"a\" cx=\"12\" cy=\"10\" r=\"2.5\"/>",
  timer: "<circle cx=\"12\" cy=\"14\" r=\"8\"/><path d=\"M9 2h6M12 2v4M18 5l2 2M12 9v5l3 2\"/>",
  precond: '<path style="fill:currentColor;stroke:none" transform="translate(1 3.273) scale(0.03051)" fill-rule="evenodd" d="M46 548 L46 557 L48 562 L51 566 L61 571 L618 571 L627 567 L631 562 L633 557 L633 548 L630 542 L625 537 L617 534 L292 534 L291 535 L280 535 L279 534 L62 534 L54 537 L48 543 Z M506 0 L498 4 L492 12 L491 17 L491 65 L490 66 L470 55 L453 43 L442 39 L430 42 L425 47 L422 54 L423 65 L429 73 L478 104 L483 106 L491 112 L491 140 L492 141 L492 151 L491 152 L491 214 L489 215 L479 210 L474 206 L457 197 L389 156 L380 155 L371 159 L365 167 L364 177 L366 183 L372 190 L402 207 L410 213 L419 217 L447 235 L469 247 L470 249 L373 303 L367 309 L365 313 L364 323 L366 329 L373 336 L377 338 L388 338 L413 325 L452 302 L478 289 L489 282 L491 283 L491 366 L485 371 L470 379 L428 405 L424 410 L422 416 L422 424 L425 431 L429 435 L435 438 L446 438 L457 432 L465 426 L489 413 L490 414 L490 469 L491 473 L497 481 L503 484 L511 485 L520 481 L524 477 L527 471 L527 457 L528 456 L527 453 L527 434 L528 433 L528 415 L529 414 L544 422 L567 438 L574 441 L583 441 L589 438 L594 433 L597 423 L596 416 L594 412 L589 407 L540 376 L528 367 L528 283 L529 282 L538 286 L548 293 L559 298 L612 329 L616 383 L620 392 L623 395 L632 399 L641 398 L646 395 L652 387 L653 384 L652 362 L651 361 L651 351 L652 350 L697 375 L709 374 L713 372 L718 366 L720 362 L720 351 L718 347 L709 339 L686 327 L670 317 L672 315 L706 299 L711 294 L714 287 L714 280 L712 274 L708 269 L700 265 L691 265 L656 282 L654 282 L632 294 L628 294 L612 284 L601 279 L594 274 L566 259 L559 254 L552 251 L550 248 L629 205 L688 237 L699 238 L705 236 L709 233 L714 224 L714 216 L712 210 L705 203 L672 186 L670 183 L711 161 L716 156 L718 152 L719 142 L717 137 L712 131 L704 128 L698 128 L680 136 L655 150 L654 149 L654 143 L655 142 L658 117 L659 116 L658 105 L656 101 L649 95 L641 93 L635 94 L627 99 L622 109 L622 115 L620 122 L620 128 L619 129 L619 135 L618 136 L618 142 L617 143 L613 171 L610 174 L529 217 L528 216 L528 113 L538 105 L543 103 L592 72 L597 64 L598 55 L595 47 L590 42 L586 40 L578 39 L567 43 L529 67 L528 66 L528 14 L527 11 L520 3 L513 0 Z M243 0 L236 2 L228 10 L208 47 L199 61 L194 72 L181 93 L177 101 L176 111 L179 118 L183 122 L189 125 L222 125 L224 127 L225 146 L230 168 L236 183 L258 224 L264 241 L266 251 L266 265 L262 284 L254 301 L230 337 L218 359 L213 371 L208 394 L208 421 L212 440 L218 456 L229 476 L238 487 L247 491 L256 491 L265 487 L271 480 L273 475 L273 463 L271 458 L262 445 L254 426 L252 417 L253 395 L256 384 L263 368 L289 327 L299 307 L306 287 L307 277 L308 276 L308 268 L309 267 L308 242 L303 220 L297 205 L288 187 L283 180 L273 159 L268 144 L267 127 L269 125 L302 125 L305 124 L313 117 L315 111 L315 104 L310 93 L294 67 L290 58 L285 51 L262 9 L256 3 L252 1 Z M67 0 L56 5 L51 12 L46 23 L42 28 L20 69 L7 90 L1 102 L1 107 L0 108 L2 116 L10 124 L13 125 L46 125 L49 127 L50 144 L55 165 L64 186 L84 221 L90 237 L92 247 L92 266 L87 285 L74 309 L57 332 L47 348 L39 364 L32 391 L32 417 L33 418 L34 428 L37 439 L47 461 L56 475 L65 486 L75 491 L85 491 L93 487 L98 482 L101 475 L101 462 L98 456 L84 437 L78 423 L76 415 L76 393 L80 381 L88 365 L113 329 L126 305 L134 280 L135 264 L136 263 L135 241 L130 219 L114 185 L99 159 L93 141 L92 127 L96 125 L127 125 L131 123 L138 115 L139 103 L86 8 L81 3 L77 1 Z"/>',
  wifi: "<path d=\"M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0M8 16a6 6 0 0 1 8 0\"/><circle class=\"k\" cx=\"12\" cy=\"20\" r=\"1\"/>",
  shield: "<path d=\"m12 2 8 4v6c0 5-8 10-8 10S4 17 4 12V6z\"/><path class=\"a\" d=\"m8 12 3 3 5-6\"/>",
  /* ── Control buttons ── */
  lock: '<g transform="translate(12 12) scale(.66) translate(-24 -24)" stroke-width="2.7" fill="none"><rect x="12" y="22" width="24" height="18" rx="4.5"/><path d="M17 22V16a7 7 0 0 1 14 0v6"/><g opacity=".5"><path d="M24 29v5"/></g></g>',
  unlock: '<g transform="translate(12 12) scale(.66) translate(-24 -24)" stroke-width="2.7" fill="none"><rect x="12" y="22" width="24" height="18" rx="4.5"/><path d="M17 22V15a7 7 0 0 1 14 0v2"/><g opacity=".5"><path d="M24 29v5"/></g></g>',
  windowclosed: '<g transform="translate(12 12) scale(.66) translate(-24 -24)" stroke-width="2.7" fill="none"><path d="M10 31.5 17 16.2Q18 14 20.4 14H34.5Q38 14 38 17.5V31.5Q38 34 35.5 34H12.5Q9.4 34 10 31.5Z"/><g opacity=".5"><path d="M21 23.5l3 3M26 21l3 3"/></g></g>',
  windowopen: '<g transform="translate(12 12) scale(.66) translate(-24 -24)" stroke-width="2.7" fill="none"><path d="M10 31.5 17 16.2Q18 14 20.4 14H34.5Q38 14 38 17.5V31.5Q38 34 35.5 34H12.5Q9.4 34 10 31.5Z"/><g opacity=".5"><path d="M26 19.5v8m-3.5-3.5 3.5 3.5 3.5-3.5"/></g></g>',
  trunk: '<g transform="translate(12 12) scale(.66) translate(-24 -24)" stroke-width="2.7" fill="none"><path d="M8.5 14.3C16 14.3 21 14.4 26.5 16.4 31 18 36 20.5 39.6 21.9L38.6 31.5Q38.2 35.9 33.4 35.9H28.5"/><path d="M8.2 35.7H15.9"/><circle cx="22.2" cy="34.6" r="5.7"/></g>',
  trunkopen: '<g transform="translate(12 12) scale(.66) translate(-24 -24)" stroke-width="2.7" fill="none"><path d="M8.5 14.3C13 14.3 17 14.3 21 14.9"/><path d="M24.5 15.6C28 11.5 33 8 40.2 6.6"/><path d="M40.2 6.6 40 9.5"/><path d="M39.6 21.9L38.6 31.5Q38.2 35.9 33.4 35.9H28.5"/><path d="M8.2 35.7H15.9"/><circle cx="22.2" cy="34.6" r="5.7"/></g>',
  tirealert: '<path d="M7.8 3.6c-.3 1.1-.9 1.8-1.7 2.7C4.2 8.3 3.2 10 3.2 12.2c0 2.3.7 4.2 2 5.7M16.2 3.6c.3 1.1.9 1.8 1.7 2.7 1.9 2 2.9 3.7 2.9 5.9 0 2.3-.7 4.2-2 5.7"/><path d="M6.4 17.9h11.2"/><path d="M7.2 17.9v2.3M10.1 17.9v2.3M13.9 17.9v2.3M16.8 17.9v2.3" stroke-width="1.5"/><path d="M12 6.6v5.6"/><circle class="k" cx="12" cy="14.9" r=".9"/>',
  chat: '<path class="a" d="M12 4.2c-4.6 0-8.3 2.9-8.3 6.5 0 1.9 1 3.6 2.7 4.8-.1 1.4-.8 2.7-1.8 3.7 2-.1 3.7-.8 5-1.8.8.2 1.6.3 2.4.3 4.6 0 8.3-2.9 8.3-6.5S16.6 4.2 12 4.2z"/><path d="M12 4.2c-4.6 0-8.3 2.9-8.3 6.5 0 1.9 1 3.6 2.7 4.8-.1 1.4-.8 2.7-1.8 3.7 2-.1 3.7-.8 5-1.8.8.2 1.6.3 2.4.3 4.6 0 8.3-2.9 8.3-6.5S16.6 4.2 12 4.2z"/>',
  interioron: '<rect x="2.8" y="4.4" width="18.4" height="6.4" rx="2.4"/><path class="a" d="M9.4 6h5.2v3.2H9.4z"/><circle cx="8.2" cy="16.4" r="3.6"/><circle cx="8.2" cy="16.4" r=".9"/><path d="M4.9 15.7h2.4M9.1 15.7h2.4M8.2 17.4v2.1"/><path d="M14.4 14.2c1.2-1 2.3 1 3.5 0s2.3 1 3.1 0M14.4 17c1.2-1 2.3 1 3.5 0s2.3 1 3.1 0M14.4 19.8c1.2-1 2.3 1 3.5 0s2.3 1 3.1 0" stroke-width="1.3"/>',
  snow: '<path d="M12 3.2v17.6M4.4 7.6l15.2 8.8M4.4 16.4l15.2-8.8"/><path d="M9.7 4.9 12 6.8l2.3-1.9M9.7 19.1 12 17.2l2.3 1.9M5.5 10.2l2.9-.5-.8-2.8M18.5 13.8l-2.9.5.8 2.8M5.5 13.8l2.9.5-.8 2.8M18.5 10.2l-2.9-.5.8-2.8"/>',
  snowoff: '<path d="M12 3.2v17.6M4.4 7.6l15.2 8.8M4.4 16.4l15.2-8.8"/><path d="M9.7 4.9 12 6.8l2.3-1.9M9.7 19.1 12 17.2l2.3 1.9M5.5 10.2l2.9-.5-.8-2.8M18.5 13.8l-2.9.5.8 2.8M5.5 13.8l2.9.5-.8 2.8M18.5 10.2l-2.9-.5.8-2.8"/><path d="M4 4l16 16"/>',
  fan: FAN,
  headlight: '<path class="a" d="M13.4 5.6a6.4 6.4 0 0 1 0 12.8h-1.6V5.6z"/><path d="M3.6 8.6h5.4M3.6 12h5.4M3.6 15.4h5.4"/>',
  horn: '<path class="a" d="M3.6 10.2h3.2l7.4-3.8v11.2l-7.4-3.8H3.6z"/><path d="M6.8 15.2l.9 3.4h2.2l-.9-3"/><path d="M17 9.4a3.6 3.6 0 0 1 0 5.2M19.6 7a7 7 0 0 1 0 10"/>',
  find: '<g transform="translate(12 12) scale(.66) translate(-24 -24)" stroke-width="2.7" fill="none"><path d="M15 15.8H33Q34 15.8 34.6 16.7L37.4 21.3Q38.9 23 38.9 25V36.6Q38.9 39 36.5 39H34.8Q33.7 39 33.2 38L32 35H15.4L14.2 38Q13.7 39 12.6 39H11Q8.5 39 8.5 36.6V25Q8.5 23 10 21.3L12.8 16.7Q13.4 15.8 15 15.8Z"/><path d="M7.5 21.5H10.5M37 21.5H40.3"/><path d="M17.4 28.7H30.6"/><g opacity=".5"><path d="M16.6 9.2 19 13.1M23.8 7.5V12.1M31.2 9.2 28.8 13.1"/></g></g>',
  refresh: '<path d="M19.6 12a7.6 7.6 0 1 1-2.3-5.5"/><path d="M19.7 4.4v4.3h-4.3"/>',
  /* ── General UI ── */
  check: '<path d="M5.2 12.6l4.3 4.3 9.3-9.6"/>',
  power: '<path d="M12 3.2v8.1"/><path d="M7.2 6.6a7.6 7.6 0 1 0 9.6 0"/>',
  alert: '<path d="M12 4.2 21 19.6H3z"/><path d="M12 10v4.1"/><path d="M12 16.9h.01" stroke-width="2.2"/>',
  info: '<circle cx="12" cy="12" r="8.4"/><path d="M12 11v5.2"/><path d="M12 7.9h.01" stroke-width="2.2"/>',
  close: '<path d="M6.2 6.2l11.6 11.6M17.8 6.2 6.2 17.8"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  pen: '<path d="M4.5 19.5h4l10-10-4-4-10 10zM13 7l4 4"/>', /* edit (refuelling rows) */
  minus: '<path d="M5.5 12h13"/>',
  up: '<path d="M6.5 14.5l5.5-5.5 5.5 5.5"/>',
  down: '<path d="M6.5 9.5l5.5 5.5 5.5-5.5"/>',
  chevu: '<path d="M6.5 14.5l5.5-5.5 5.5 5.5"/>',
  chevd: '<path d="M6.5 9.5l5.5 5.5 5.5-5.5"/>',
  chevr: '<path d="M9.5 6.5l5.5 5.5-5.5 5.5"/>',
  pulse: '<path d="M3 12.5h4l2.2-5.5 3.6 11 2.4-5.5H21"/>',
  chevl: '<path d="M14.5 6.5l-5.5 5.5 5.5 5.5"/>',
  sliders: '<path d="M4 7h8.2M17 7h3M4 17h3M12.2 17H20"/><circle cx="14.6" cy="7" r="2.3"/><circle cx="9.6" cy="17" r="2.3"/>',
  eye: '<path d="M2.8 12S6 6.2 12 6.2 21.2 12 21.2 12 18 17.8 12 17.8 2.8 12 2.8 12z"/><circle class="a" cx="12" cy="12" r="2.7"/>',
  trash: '<path d="M5 7h14M10 7V5h4v2M7 7l.8 12h8.4L17 7"/><path d="M10.2 10.5v5.5M13.8 10.5v5.5"/>',
  image: '<rect x="3.5" y="5" width="17" height="14" rx="3"/><circle cx="9" cy="10" r="1.6" class="k"/><path d="M4 17l4.6-4.4 3.2 3 3-3L20 17"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6.5c0-1.1-.9-2-2-2h-7c-1.1 0-2 .9-2 2v7c0 1.1.9 2 2 2h2"/>',
  /* ── Status / connection / charging ── */
  bolt: '<path class="a" d="M13.2 3 6.4 13.4h4.9L10.6 21l7-10.6h-5z"/>',
  plug: '<path d="M9 3v4.5M15 3v4.5"/><path class="a" d="M6.2 7.5h11.6v3.3a5.8 5.8 0 0 1-11.6 0z"/><path d="M12 16.6V21"/>',
  cloudcheck: '<path d="M7.6 18.4h9.1a3.9 3.9 0 0 0 .6-7.7A5.6 5.6 0 0 0 6.4 9.3a4.6 4.6 0 0 0 1.2 9.1z"/><path d="M9.6 13.7l1.8 1.8 3.1-3.2"/>',
  cloudoff: '<path d="M7.6 18.4h9.1a3.9 3.9 0 0 0 .6-7.7A5.6 5.6 0 0 0 6.4 9.3a4.6 4.6 0 0 0 1.2 9.1z"/><path d="M4 4l16 16"/>',
  /* ── Vehicle ── */
  carside: '<path d="M3.5 15.5v-2.2c0-.7.4-1.3 1-1.6l2.6-1.1 2.1-2.6c.3-.4.8-.6 1.3-.6h4.2c.5 0 1 .2 1.3.6l2 2.6 2.1.7c.6.2 1 .8 1 1.4v2.8"/><path class="a" d="M9.4 8.5l-1.3 2.6h8.2l-1.6-2.6"/><circle cx="7.6" cy="16" r="1.9"/><circle cx="16.6" cy="16" r="1.9"/><path d="M3.5 15.5h2.2M9.5 15.5h5.2M18.5 15.5h2"/>',
  cartop: '<path d="M8.2 3.8h7.6c1.1 0 2 .9 2 2v12.4c0 1.1-.9 2-2 2H8.2c-1.1 0-2-.9-2-2V5.8c0-1.1.9-2 2-2z"/><path class="a" d="M8.4 8.4h7.2l.6 4.1H7.8z"/><path d="M8.6 17.2h6.8"/><path d="M4.6 8.4v2M19.4 8.4v2"/>',
  interior: '<rect x="2.8" y="4.4" width="18.4" height="6.4" rx="2.4"/><path class="a" d="M9.4 6h5.2v3.2H9.4z"/><circle cx="8.2" cy="16.4" r="3.6"/><circle cx="8.2" cy="16.4" r=".9"/><path d="M4.9 15.7h2.4M9.1 15.7h2.4M8.2 17.4v2.1"/><path d="M14.6 14.2h6.2M14.6 17h6.2M14.6 19.8h6.2" stroke-width="1.3"/>',
  steering: '<circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="1.9"/><path d="M3.9 12h6.2M13.9 12h6.2M12 14v6.2"/>',
  heatwave: '<path d="M8.5 4.5c-1.6 1.6 1.6 3.4 0 5s1.6 3.4 0 5M12.5 4.5c-1.6 1.6 1.6 3.4 0 5s1.6 3.4 0 5M16.5 4.5c-1.6 1.6 1.6 3.4 0 5s1.6 3.4 0 5"/><path d="M6 19h12"/>',
  seat: SEAT,
  seatheat: '<path class="k" fill-rule="evenodd" d="M4.6 5.2C4.1 3.3 5.2 1.7 7 1.7c1.7 0 2.8 1.3 2.5 2.9l1.7 7.1c1.2.5 2 .6 3 .6h4.4c1.6 0 2.9 1.2 2.9 2.8 0 1.4-1.1 2.5-2.5 2.5H9.7c-1.2 0-2.2-.8-2.5-1.9zM5.74 5.53L8.04 13.93C8.3 14.45 9.1 14.73 10.2 14.73L18.5 14.73L18.5 15.68L10.2 15.68C9.5 15.68 9.1 14.8 8.96 13.68L6.66 5.28Z"/><path class="k" d="M7.6 19.3h12.4a.9.9 0 0 1 0 1.8H7.6a.9.9 0 0 1 0-1.8z"/><g fill="none" style="stroke:var(--w,#ff6a4d)" stroke-width="1.5" stroke-linecap="round"><path d="M12.6 10.2c-1.3-1.3 1.3-2.5 0-3.8s1.3-2.5 0-3.8"/><path d="M15.4 10.2c-1.3-1.3 1.3-2.5 0-3.8s1.3-2.5 0-3.8"/><path d="M18.2 10.2c-1.3-1.3 1.3-2.5 0-3.8s1.3-2.5 0-3.8"/></g>',
  seatvent: '<path class="k" fill-rule="evenodd" d="M4.6 5.2C4.1 3.3 5.2 1.7 7 1.7c1.7 0 2.8 1.3 2.5 2.9l1.7 7.1c1.2.5 2 .6 3 .6h4.4c1.6 0 2.9 1.2 2.9 2.8 0 1.4-1.1 2.5-2.5 2.5H9.7c-1.2 0-2.2-.8-2.5-1.9zM5.74 5.53L8.04 13.93C8.3 14.45 9.1 14.73 10.2 14.73L18.5 14.73L18.5 15.68L10.2 15.68C9.5 15.68 9.1 14.8 8.96 13.68L6.66 5.28Z"/><path class="k" d="M7.6 19.3h12.4a.9.9 0 0 1 0 1.8H7.6a.9.9 0 0 1 0-1.8z"/><g fill="none" style="stroke:var(--w,#38bdf8)" stroke-width="1.5" stroke-linecap="round"><path d="M12.4 10.4c0-2.6 1.6-3.4 1.6-5.4"/><path d="M15.6 10.4c0-3.6 1.6-4.6 1.6-7.4"/><path d="M18.8 10.4c0-2.6 1.4-3.4 1.4-5.4"/></g>',
  door: '<path d="M8.4 4.8h7.4c1.1 0 2 .9 2 2v10.4c0 1.1-.9 2-2 2H8.4c-1.1 0-2-.9-2-2V6.8c0-1.1.9-2 2-2z"/><path class="a" d="M6.4 10.2 2.8 7.8v6.6l3.6 1.8z"/><path d="M9 9h6.2l.6 2.4H8.6z"/>',
  hood: '<path d="M3.2 17.6v-4.1l2.2-4.3h13.2l2.2 4.3v4.1z"/><path class="a" d="M7.4 9.2l.9-3.3h7.4l.9 3.3z"/><path d="M6 17.6v2M18 17.6v2"/>',
  /* ── Measurements ── */
  gauge: '<path d="M4.6 17.6a8.2 8.2 0 1 1 14.8 0"/><path class="a" d="M12 14.2l3.6-4.6 1 .8z"/><circle cx="12" cy="14.8" r="1.2" class="k"/>',
  thermo: '<path d="M10 14.2V5.9a2 2 0 1 1 4 0v8.3a3.9 3.9 0 1 1-4 0z"/><path d="M12 9.5v6.3" stroke-width="2"/>',
  drop: '<path class="a" d="M12 3.6s5.4 5.6 5.4 9.6a5.4 5.4 0 0 1-10.8 0c0-4 5.4-9.6 5.4-9.6z"/>',
  fuel: '<path d="M5 20V6.2C5 5.5 5.5 5 6.2 5h5.6c.7 0 1.2.5 1.2 1.2V20M4 20h10"/><path class="a" d="M7 7.6h4.2v3.4H7z"/><path d="M13 9.4h2.2c.8 0 1.5.7 1.5 1.5v4.7a1.5 1.5 0 0 0 3 0V8.3l-2.4-2.4"/>',
  battery: '<rect x="3" y="7.4" width="16.2" height="9.2" rx="2.4"/><path d="M21.4 10.6v2.8"/><path class="a" d="M5.6 10h5.2v4H5.6z"/>',
  battery12: '<rect x="3" y="8.2" width="18" height="11" rx="2.2"/><path d="M7 8.2V5.9h3v2.3M14 8.2V5.9h3v2.3"/><path d="M6.8 13.7h3.2M14.2 13.7h3.2M15.8 12.1v3.2"/>',
  leaf: '<path class="a" d="M5 19c0-8 4.6-13.4 14-14 .4 8.6-4.6 13.6-12.6 13.2"/><path d="M5 19c2.6-4.6 5.4-7 9-8.6"/>',
  road: '<path d="M8.4 3.6 5 20.4M15.6 3.6 19 20.4"/><path d="M12 5v2.6M12 10.7v2.6M12 16.4V19" stroke-width="1.8"/>',
  /* ── Diagnostics (telltales) ── */
  airbag: '<circle cx="12" cy="12" r="9.6" stroke-width="1.7"/><circle cx="11.2" cy="9.1" r="2.4" class="k"/><circle cx="15.6" cy="7.6" r="1.25" class="k"/><path d="M7.9 16.5l3-4" stroke-width="1.8"/><path d="M12.7 13.5l3.1-3" stroke-width="2.3"/><path d="M13.7 14.8l.2 2.2" stroke-width="1.3"/><path d="M17.7 9.2l1-.5" stroke-width="1"/>',
  abs: '<circle cx="12" cy="12" r="9.6" stroke-width="1.7"/><text x="12" y="14.4" text-anchor="middle" font-size="6.6" font-weight="700" font-family="sans-serif" fill="currentColor" stroke="none">ABS</text>',
  brake: '<circle cx="12" cy="12" r="9.6" stroke-width="1.7"/><path d="M7.3 8.6c-1.3 2-1.3 4.8 0 6.8M16.7 8.6c1.3 2 1.3 4.8 0 6.8"/><path d="M12 8.6v3.8"/><path d="M12 15.3h.01" stroke-width="2.1"/>',
  fluid: '<path class="a" d="M12 3.8s5.2 5.4 5.2 9.2a5.2 5.2 0 0 1-10.4 0c0-3.8 5.2-9.2 5.2-9.2z"/><path d="M12 11v3"/><path d="M12 16.4h.01" stroke-width="2"/>',
  engine: '<path d="M4 10v5M20 10v5M6.4 7h2.5l1.2-1.6h4.4L15.7 7h2.4c.5 0 .9.4.9.9v8.4c0 .5-.4.9-.9.9H6.4c-.5 0-.9-.4-.9-.9V7.9c0-.5.4-.9.9-.9z"/><path class="a" d="M9.2 11h5.6v3H9.2z"/>',
  tire: '<circle cx="12" cy="12" r="8.4"/><circle class="a" cx="12" cy="12" r="3.3"/><path d="M12 8.7V3.6M12 20.4v-5.1M8.7 12H3.6M20.4 12h-5.1" stroke-width="1.4"/>',
  key: '<circle cx="7.9" cy="12" r="3.5"/><path d="M11.4 12H21M17.4 12v3.2M20.1 12v2.2"/>',
  speedlimit: '<path d="M4.6 17.6a8.2 8.2 0 1 1 14.8 0"/><path d="M12 14.4l-3.6-3.2"/><path d="M5 20h14" stroke-width="1.8"/>',
  /* ── Devices (the owner's own kit: the car, a charger, a switch, a socket, a garage door) ── */
  car: '<path d="M4.4 17.6v-3.2c0-.8.4-1.5 1.1-1.9l1.2-.7 1.5-3.1c.3-.7 1-1.1 1.8-1.1h4c.8 0 1.5.4 1.8 1.1l1.5 3.1 1.2.7c.7.4 1.1 1.1 1.1 1.9v3.2H4.4z"/><path class="a" d="M8.8 11.7l1.2-2.9h4l1.2 2.9z"/><path d="M7 13.5h2.3M14.7 13.5H17"/><path d="M7 17.6v1.7M17 17.6v1.7"/>',
  charger: '<rect x="6.6" y="3.2" width="10.4" height="9.2" rx="2.2"/><path class="a" d="M12.9 5 10.1 8.7h2.2l-.8 2.6L15 8.7h-2.2z"/><path d="M11.8 12.4v8M9.2 20.4h5.2"/>',
  switch: '<rect x="2.8" y="7.6" width="18.4" height="8.8" rx="4.4"/><circle class="a" cx="16.2" cy="12" r="2.7"/>',
  socket: '<rect x="3.6" y="3.6" width="16.8" height="16.8" rx="4"/><path d="M12 7.2v2.8"/><circle class="k" cx="9.2" cy="14.4" r="1.1"/><circle class="k" cx="14.8" cy="14.4" r="1.1"/>',
  garagedoor: '<rect x="3.4" y="4.6" width="17.2" height="15.8" rx="1.4"/><path d="M3.4 9.4h17.2M3.4 14h17.2"/><path d="M10.3 17.2h3.4"/>',
};
/* Icons from HA: "mdi:car-brake-abs" etc. (Material Design Icons, Apache-2.0 — already inside HA, no download from the internet) */
const MDI_RE = /^[a-z][a-z0-9]*:[a-z0-9][a-z0-9-]*$/i;
const ICON_VB = {};
const ico = (n, cls = "") => MDI_RE.test(n || "") ? `<ha-icon class="i ${cls}" icon="${n}"></ha-icon>`
  : !ICONS[n] && TT[n] ? tt(n, cls) : `<svg width="24" height="24" class="i ${ICON_VB[n] ? "w " : ""}${cls}" viewBox="${ICON_VB[n] || "0 0 24 24"}" aria-hidden="true">${ICONS[n] || ICONS.info}</svg>`;
/* Diagnostics icons: filled dashboard pictograms (02_telltales.js). Whatever has none of its own goes in the same ring. */
const BADGE_NATIVE = new Set(["airbag", "abs"]); /* already have their own ring (as the user wanted them) */
const icoBadge = (n, cls = "") => TT[n] ? tt(n, cls) : BADGE_NATIVE.has(n) || MDI_RE.test(n || "") ? ico(n, cls)
  : `<svg width="24" height="24" class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.6" stroke-width="1.7"/><g transform="translate(12 12) scale(.58) translate(-12 -12)" stroke-width="2.7">${ICONS[n] || ICONS.info}</g></svg>`;
