/* Card component contract: the built card registers its feature components once, in the fixed order, and no module wraps _render any more. */
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const bundle = fs.readFileSync(path.resolve(__dirname, "../custom_components/deepal_companion/frontend/companion-card.js"), "utf8");
let checks = 0; const ok = (value, message) => { assert.ok(value, message); checks++; };

ok(!/prototype\._render\s*=/.test(bundle), "no module may wrap DeepalS05Card.prototype._render");
const order = JSON.parse(bundle.match(/const CARD_COMPONENT_ORDER = (\[[^\]]*\]);/)[1]);
assert.deepStrictEqual(order, ["design", "charge-prompt", "refuel", "charge-curve", "charge-cost", "location", "trips", "departure", "valet", "xmas", "costumes"]); checks++;
const registered = [...bundle.matchAll(/registerCardComponent\(\{\s*id:\s*"([^"]+)"/g)].map((m) => m[1]);
assert.deepStrictEqual([...registered].sort(), [...order].sort(), "each component is registered exactly once"); checks++;

/* The registry itself: fixed order, reverse destroy order, duplicates and unknown ids refused, every phase optional. */
const start = bundle.indexOf("const CARD_COMPONENT_ORDER"), end = bundle.indexOf("class DeepalS05Card extends HTMLElement");
const ctx = {}; vm.createContext(ctx);
vm.runInContext(bundle.slice(start, end) + ";this.register=registerCardComponent;this.run=runCardComponents;", ctx);
const log = [];
for (const id of ["charge-cost", "design", "refuel", "charge-curve", "location"]) ctx.register({ id, update: (card) => log.push("u:" + id + ":" + card.n), destroy: () => log.push("d:" + id) });
ctx.register({ id: "charge-prompt", update: () => log.push("u:charge-prompt:1") });
assert.throws(() => ctx.register({ id: "design", update() {} }), /registered twice/); checks++;
assert.throws(() => ctx.register({ id: "other", update() {} }), /Unknown card component/); checks++;
ctx.run({ n: 1 }, "update"); ctx.run({ n: 1 }, "mount"); ctx.run({ n: 1 }, "destroy");
assert.deepStrictEqual(log, ["u:design:1", "u:charge-prompt:1", "u:refuel:1", "u:charge-curve:1", "u:charge-cost:1", "u:location:1", "d:location", "d:charge-cost", "d:charge-curve", "d:refuel", "d:design"]); checks++;

/* Cleanup order: component destroys run first in the card's own disconnectedCallback, while _el and the DOM are intact; the
   Energy panel cleanup follows, then timers; the bridge teardown (save, unsubscribe) wraps it and runs before. Destroys use only
   their own state, so that order is safe. */
ok(/  disconnectedCallback\(\) \{\n    runCardComponents\(this, "destroy"\);\n    const en = this\._enEl; this\._enEl = null; en\?\.energyCleanup\?\.\(\);\n    clearTimeout\(this\._pendTick\)/.test(bundle), "component destroys run first in the base disconnect");
ok(/  connectedCallback\(\) \{[\s\S]*?runCardComponents\(this, "mount"\);\n  \}/.test(bundle), "component mounts run in the base connect");

/* Statistics live in their own component; the card keeps only thin adapters. */
ok(/class CompanionStats \{/.test(bundle), "the statistics component is in the card bundle");
ok(!/_statSvg|_statPick|_rangeLoad|_statHist/.test(bundle), "the old statistics methods are gone from the card");
ok(/_statFetch\(id, period, start\) \{ return this\._stats\(\)\.fetch\(/.test(bundle), "_statFetch stays only as a thin adapter");
/* card.js keeps one include marker per extracted block (source/styles, source/core, source/ui); the build puts each file back
   verbatim. The source checks below read the expanded text, so a block moved into a fragment is still checked. */
const { expandIncludes } = require("../scripts/build.cjs");
const rawCard = fs.readFileSync(path.resolve(__dirname, "../source/card.js"), "utf8");
const source = expandIncludes(rawCard, path.resolve(__dirname, "../source"));
const markers = [...rawCard.matchAll(/\/\*@include ([\w./-]+)\*\//g)].map((m) => m[1]);
ok(markers.length >= 20 && new Set(markers).size === markers.length, "every card fragment is included once by card.js");
ok(!source.includes("/*@include"), "the expanded card source has no markers left");
for (const rel of markers.filter((r) => r.endsWith(".css"))) {
  const css = fs.readFileSync(path.resolve(__dirname, "../source", rel), "utf8").replace(/\r\n/g, "\n"); /* a Windows checkout may hold CRLF; the bundle is built with LF */
  ok(!/[`\\]|\$\{/.test(css), rel + " is static CSS");
  ok(!/\?v=|deepal-s05|__DEEPAL_S05_/.test(css), rel + " has no build-rewritten text");
  ok(bundle.split(css).length === 2, rel + " appears exactly once, verbatim, in the bundle (provenance swap)");
}
ok(source.includes("${energyTileCss()}.cap-h {"), "the energy tile CSS keeps its place in the card stylesheet");
ok(!/this\._st(Range|Seen|Data|Y)\b/.test(source), "statistics state is not kept on the card");
/* Charging controls live in CompanionCharging; the card keeps adapters, the plan sheet flag and the shared confirm sheet. */
ok(/class CompanionCharging \{/.test(bundle), "the charging controls component is in the card bundle");
ok(!/this\._(clBusy|planBusy)\b|_clInfo = info|this\._planDraft = \{/.test(source), "charging state is not kept on the card");
ok(/_clFetch\(force\) \{ return this\._charging\(\)\.clFetch\(force\); \}/.test(source), "_clFetch stays only as a thin adapter");
/* Energy tile: markup, exclusive CSS and the animation-keeping write live in companion-energy-tile.js; the card stylesheet includes
   the CSS at its old place (cascade order unchanged) and the card only passes values in. */
ok(/function energyTileCss\(\)/.test(bundle) && /function energyTileMarkup\(m\)/.test(bundle) && /function energyTilePaint\(host, markup, charging\)/.test(bundle), "energy tile functions are in the bundle");
ok(source.includes("${energyTileCss()}") && !/\.gauge \{ position:absolute/.test(source), "energy CSS is included from the module, not duplicated in the card");
ok(!/getAnimations|hgArc|tgMark|rollMarkup/.test(source), "energy tile markup and animation keeping are not in the card");
const tile = fs.readFileSync(path.resolve(__dirname, "../source/companion-energy-tile.js"), "utf8");
ok(!/\?v=|deepal-s05|__DEEPAL_S05_|this\./.test(tile), "the energy tile has no build-rewritten text and no card access");
console.log("PASS: card component contract (" + checks + " checks)");
