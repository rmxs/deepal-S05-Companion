// Readability of every theme colour, straight from source/colour-tokens.json (no browser).
// Text on a solid accent needs 4.5:1 in both themes; the accent as an icon or bar on the card surface needs 3:1.
// Green on a light card keeps its original shade (lightLegacy) and is exempt from the surface rule.
const fs = require("fs"), assert = require("assert");
const { accents } = JSON.parse(fs.readFileSync("source/colour-tokens.json", "utf8"));
const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const DARK_CARD = [35, 37, 40], LIGHT_CARD = [255, 255, 255], problems = [], ids = new Set();
for (const a of accents) {
  assert(!ids.has(a.id), "duplicate accent id " + a.id); ids.add(a.id);
  for (const k of ["dark", "light", "ink", "inkLight"]) assert(Array.isArray(a[k]) && a[k].length === 3 && a[k].every((v) => Number.isInteger(v) && v >= 0 && v <= 255), a.id + "." + k + " must be [R,G,B]");
  const checks = [["text on accent (dark theme)", ratio(a.ink, a.dark), 4.5], ["text on accent (light theme)", ratio(a.inkLight, a.light), 4.5], ["accent on dark card", ratio(a.dark, DARK_CARD), 3]];
  if (!a.lightLegacy) checks.push(["accent on light card", ratio(a.light, LIGHT_CARD), 3]);
  for (const [what, got, want] of checks) if (got < want) problems.push(a.id + ": " + what + " is " + got.toFixed(2) + ":1, needs " + want + ":1");
}
assert.strictEqual(accents[0].id, "green", "the first accent is the default and must be green");
assert.deepStrictEqual(problems, [], "\n" + problems.join("\n"));

// The windows over the light card write status words and figures in these shades: text needs 4.5:1 on the white sheet and on
// the faint tint (8%) of the same colour that a pill or note puts behind it.
const { onLight } = JSON.parse(fs.readFileSync("source/colour-tokens.json", "utf8")), lightProblems = [];
for (const [name, c] of Object.entries(onLight)) {
  assert(Array.isArray(c) && c.length === 3 && c.every((v) => Number.isInteger(v) && v >= 0 && v <= 255), "onLight." + name + " must be [R,G,B]");
  const tint = c.map((v) => Math.round(v * .08 + 255 * .92));
  for (const [what, got] of [["white", ratio(c, LIGHT_CARD)], ["its own tint", ratio(c, tint)]]) if (got < 4.5) lightProblems.push(name + " on " + what + " is " + got.toFixed(2) + ":1, needs 4.5:1");
}
assert.deepStrictEqual(lightProblems, [], "\n" + lightProblems.join("\n"));

// Shared switch (source/companion-shared.css): the knob and track are non-text UI, so each pair needs 3:1.
// Dark themes: the knob follows the theme text colour when off and the accent ink when on. Light themes: a white knob on a deeper
// track (switchTones in source/card.js). The switched-off track mixes 49% text into the card.
const css = fs.readFileSync("source/companion-shared.css", "utf8");
assert.ok(css.includes("background:var(--cp-sw-knob,var(--primary-text-color,#fff))"), "the off knob uses the adaptive token");
assert.ok(css.includes("background:var(--cp-sw-knob-on,var(--cp-ink))"), "the on knob uses the accent ink");
const builder = fs.readFileSync("scripts/build-tokens.cjs", "utf8");
assert.ok(builder.includes("--cp-sw-knob:var(--primary-text-color,#fff);--cp-sw-knob-on:var(--cp-ink);"), "the knob tokens come from the shared builder");
assert.ok(builder.includes("var(--cp-track-mix,49%)"), "the track uses the measured 49% mix");
// The Control Center (and its Alert Center) uses the shared switch in its own 44 px box (.ccsw): it takes the shared rules and keeps no copy.
const cc = fs.readFileSync("custom_components/deepal_companion/frontend/companion-control-center.js", "utf8");
assert.ok(css.includes(".ccsw input:checked+.sw,"), "the shared switch covers the Control Center's markup");
assert.ok(cc.includes("this.UI?.sharedCss"), "the Control Center loads the shared rules");
assert.ok(!/\.ccsw [^{}]*\.sw(::after)?\{/.test(cc), "the Control Center keeps no switch look of its own");
// The sliding highlight: the bars that ui-tools.js serves are the bars that companion-shared.css colours.
const bars = fs.readFileSync("source/ui/ui-tools.js", "utf8").match(/BARS: "([^"]+)"/)[1].split(",").sort();
const styled = [...css.matchAll(/:is\(([^)]*)\)>button:is\([^)]*\)[,{]/g)].flatMap((m) => m[1].split(","));
assert.deepStrictEqual([...new Set(styled)].sort(), bars, "UI.BARS and companion-shared.css name the same choice bars");
const MIX = .49, SW_LIGHT_TEXT = [33, 33, 33], SW_DARK_TEXT = [225, 225, 225], SW_LIGHT_CARD = [255, 255, 255], SW_DARK_CARD = [28, 28, 30];
const mixed = (fg, bg) => fg.map((v, i) => Math.round(v * MIX + bg[i] * (1 - MIX)));
const cardSource = fs.readFileSync("source/card.js", "utf8"), switchTones = new Function(cardSource.match(/\/\*accents:begin\*\/([\s\S]*?)\/\*accents:end\*\//)[1] + cardSource.match(/const switchTones = [\s\S]*?\n\};/)[0] + "return switchTones;")();
const tonesOf = (id, dark, own) => { const set = {}; switchTones({style: {setProperty: (k, v) => { if (v) set[k] = v; else delete set[k]; }}}, id, dark, own); return set; };
assert.deepStrictEqual(tonesOf("green", true), {}, "dark themes keep the shared switch tokens");
assert.strictEqual(tonesOf("green", false, true)["--cp-sw-on"], "var(--ds-ok-sw,rgb(" + onLight.ok.join(",") + "))", "the panel follows a green the user chose");
for (const file of ["source/companion-shared.css"]) assert.ok(fs.readFileSync(file, "utf8").includes("var(--cp-sw-on,"), file + ": the on track uses the shared switch token");
assert.ok(!/\.dk-sw(::after)?\{/.test(fs.readFileSync("source/ui/design-kit.js", "utf8")), "design-kit.js draws no switch of its own: .dk-sw is in companion-shared.css");
const WHITE = [255, 255, 255], lightOn = (a) => { const set = tonesOf(a.id, false); assert.strictEqual(set["--cp-sw-knob"], "#fff"); assert.strictEqual(set["--cp-sw-knob-on"], "#fff"); return set["--cp-sw-on"].match(/\d+/g).map(Number); };
const switchProblems = [], off = {};
for (const [theme, text, card] of [["light", SW_LIGHT_TEXT, SW_LIGHT_CARD], ["dark", SW_DARK_TEXT, SW_DARK_CARD]]) {
  const track = mixed(text, card);
  off[theme] = {knob: ratio(theme === "dark" ? text : WHITE, track), track: ratio(track, card)};
  for (const [what, got] of [["knob / off track", off[theme].knob], ["off track / card", off[theme].track]]) {
    if (got < 3) switchProblems.push(theme + ": " + what + " is " + got.toFixed(2) + ":1, needs 3:1");
  }
  for (const a of accents) {
    const got = theme === "dark" ? ratio(a.ink, a.dark) : ratio(WHITE, lightOn(a));
    if (got < 3) switchProblems.push(a.id + " " + theme + ": on knob / accent is " + got.toFixed(2) + ":1, needs 3:1");
  }
}
assert.deepStrictEqual(switchProblems, [], "\n" + switchProblems.join("\n"));
const worstOn = Math.min(...accents.map((a) => Math.min(ratio(a.ink, a.dark), ratio(WHITE, lightOn(a)))));
console.log("Accent contrast test passed (" + accents.length + " colours).");
console.log("Switch contrast: OFF knob " + off.light.knob.toFixed(2) + ":1 light / " + off.dark.knob.toFixed(2) + ":1 dark; " +
  "track " + off.light.track.toFixed(2) + ":1 light / " + off.dark.track.toFixed(2) + ":1 dark; worst ON " + worstOn.toFixed(2) + ":1.");
