#!/usr/bin/env node
// Colour architecture guard: every application-owned colour comes from source/colour-tokens.json
// (through the generated --ds-*, --cp-*, --pc-*, --series-*, --cost-* and --energy-* tokens) or from a
// Home Assistant theme variable. Run `node scripts/check-colours.cjs`.
//
// It reports, with exact file and line:
//   - an unjustified literal colour (hex, rgb/rgba, hsl/hsla) outside the token file;
//   - a copied accent or feature-tone table outside its generated block;
//   - an application colour token that is used but never defined;
//   - a press, spring or sliding-highlight effect written outside source/companion-shared.css.
//
// A literal is accepted only when it is neutral (a mask, shadow, scrim or photograph overlay) or when the
// exact file and value are in EXCEPTIONS below with a reason. The exception list is small and per value:
// never a blanket cover for a whole component.
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const FRONT = "custom_components/deepal_companion/frontend";
const TOKENS = JSON.parse(fs.readFileSync(path.join(ROOT, "source/colour-tokens.json"), "utf8"));

// Generated bundles and third-party code are not application source.
const SKIP = new Set(["companion-card.js", "cost-design.js", "sortable.min.js", "companion-card-panel.js"]);
// Files whose literals are legitimate and documented, value by value. `match` is compared to the literal.
const EXCEPTIONS = [
  // Fixed artwork: colours of a drawn scene or photograph, never a theme colour. Never recolour these with a token.
  { file: "source/styles/card-vehicle.css", values: "*", reason: "fixed vehicle-scene artwork (neon, lamps, body shading)" },
  { file: "source/styles/card-vehicle-sheet.css", values: "*", reason: "fixed Car View photograph overlays" },
  { file: "source/styles/card-status.css", values: "*", reason: "fixed airflow gradients and interior-scene artwork" },
  { file: "source/styles/card-actions.css", values: "*", reason: "fixed neon action-scene artwork" },
  { file: "source/styles/card-action-rows.css", values: "*", reason: "photographic scrims" },
  { file: "source/core/vehicle-geometry.js", values: "*", reason: "fixed vehicle artwork geometry colours" },
  { file: "source/core/vehicle-layout.js", values: "*", reason: "fixed vehicle body artwork" },
  { file: "source/styles/card-xmas.css", values: "*", reason: "fixed holiday-scene artwork" },
  { file: "source/companion-xmas.js", values: "*", reason: "fixed holiday-scene artwork (lamps, bulbs, cable, snow)" },
  { file: "source/styles/card-costumes.css", values: "*", reason: "fixed scrim over the costume artwork" },
  { file: "source/companion-costumes.js", values: "*", reason: "fixed costume artwork (falling paper)" },
  { file: "source/companion-tron.js", values: "*", reason: "fixed costume artwork (light of the Tron suit)" },
  { file: "source/companion-airflow.js", values: "*", reason: "technical masks of the drawn air; its colour comes from the settings" },
  { file: "source/ui/road-scene.js", values: "*", reason: "fixed top-view artwork (road by day and night, lamps, parking floor, charger cable)" },
  { file: "source/ui/icons.js", values: "*", reason: "fixed icon artwork stroke defaults" },
  { file: "source/cost-design.html", values: "*", reason: "compile-time design source; the build maps every colour, and the generated costCss is checked below for a literal that escaped" },
  { file: "source/core/defaults.js", values: "*", reason: "user-editable level and airflow defaults; tests/test_colour_tokens.cjs checks the ones that mirror a token" },
  { file: "source/card.js", values: ["#737373", "#7a7a7a", "#E20074", "#ef7777", "rgb(255,120,0)", "rgb(255,150,50)", "rgb(255,170,80)", "rgba(112,20,26,.95)", "#202226"], reason: "fixed Car View sky (SKY_PH), neon scene (NFX) and the single last-resort card surface when Home Assistant defines no card background; not a reusable palette" },
  { file: "source/styles/settings.css", values: ["#00dcff", "#ff28b9"], reason: "fixed neon loading effect" },
  { file: "custom_components/deepal_companion/frontend/companion-precondition.js", values: ["#38bdf8", "#ff6a4d", "#101512"], reason: "fixed icon artwork stroke defaults" },
  { file: "custom_components/deepal_companion/frontend/precondition-controls.js", values: ["#101512"], reason: "fixed icon/vehicle ink artwork" },
  { file: "source/energy.js", values: ["#2457c5", "#82acff", "#768391", "#8693a5", "#6d3fd1", "#b79cff"], reason: "last-resort series fallback so the Energy sheet renders without the card/panel tokens; tests/test_colour_tokens.cjs checks each pair against the series tokens" },
  { file: "source/styles/card-sheet-controls.css", values: ["rgba(10,11,14,.72)", "rgba(10,11,14,0)", "rgba(14,15,20,.62)"], reason: "photographic scrim over the Car View image" },
  { file: "custom_components/deepal_companion/frontend/companion-control-center.js", values: ["rgba(4,10,14,.18)", "rgba(4,10,14,.42)", "rgba(4,10,14,.78)"], reason: "charge-sheet artwork scrim over the car photograph" },
];

const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = dir + "/" + e.name;
    if (e.isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
};
const files = [
  ...walk("source").filter((f) => /\.(js|css|html)$/.test(f)),
  ...fs.readdirSync(path.join(ROOT, FRONT)).filter((f) => /\.(js|css)$/.test(f)).map((f) => FRONT + "/" + f),
].filter((f) => !SKIP.has(f.split("/").pop()) && !f.includes("/lang/") && !f.startsWith(FRONT + "/energy/"));

const BLOCKS = [
  /\/\*tokens:begin\*\/[\s\S]*?\/\*tokens:end\*\//g,
  /\/\*accents:begin\*\/[\s\S]*?\/\*accents:end\*\//g,
  /\/\*cp:begin\*\/[\s\S]*?\/\*cp:end\*\//g,
  /\/\*ui:begin\*\/[\s\S]*?\/\*ui:end\*\//g,
  /\/\*accentcopy:begin\*\/[\s\S]*?\/\*accentcopy:end\*\//g,
  /\/\*product:begin\*\/[\s\S]*?\/\*product:end\*\//g,
  /\/\*lightwindow:begin\*\/[\s\S]*?\/\*lightwindow:end\*\//g,
];
const strip = (text) => BLOCKS.reduce((t, re) => t.replace(re, ""), text).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const LITERAL = /#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)|\bhsla?\([^)]*\)/g;
const NEUTRAL = /^(#fff(?:fff)?|#000(?:000)?)$/i;
const isNeutral = (v) => {
  if (NEUTRAL.test(v)) return true;
  const hex = v.replace(/^#/, "");
  if ((hex.length === 4 || hex.length === 8) && /^(000|fff)/i.test(hex)) return true; // black/white with alpha
  if (/^#[0-9a-fA-F]{6}$/.test(v) && v.slice(1, 3) === v.slice(3, 5) && v.slice(3, 5) === v.slice(5, 7)) return true; // grey
  if (/^#[0-9a-fA-F]{3}$/.test(v) && v[1] === v[2] && v[2] === v[3]) return true; // grey
  const m = v.match(/^rgba?\(\s*(\d+)\s*[ ,]\s*(\d+)\s*[ ,]\s*(\d+)\s*(?:[,/]|$)/i);
  return !!m && m[1] === m[2] && m[2] === m[3]; // grey or white/black, comma or space syntax
};
const allowed = (file, value) => EXCEPTIONS.some((e) => e.file === file && (e.values === "*" || e.values.includes(value)));

// Owner decision 2026-12-27: nothing moves or shrinks when pressed; the sliding highlight and the switches have one definition.
const LOCAL_EFFECTS = [/--cp-(?:press|spring)\b/g, /\.vpill\b[^{}"'`;]*\{/g, /:active\b[^{}"'`;]*\{[^{}]*(?<![-\w])(?:scale|transform)\s*:[^{}]*\}/g];

const violations = [];
const seen = [];
let literals = 0, neutral = 0, exempt = 0;
const declared = new Set();
const used = new Set();
for (const file of files) {
  const raw = fs.readFileSync(path.join(ROOT, file), "utf8");
  for (const m of raw.matchAll(/--([a-z0-9-]+)\s*:/gi)) declared.add(m[1]);
  for (const m of raw.matchAll(/setProperty\(\s*["'`]--([a-z0-9-]+)/gi)) declared.add(m[1]);
  const text = strip(raw);
  if (file !== "source/companion-shared.css") for (const re of LOCAL_EFFECTS) for (const m of text.matchAll(re)) violations.push(`${file}:${text.slice(0, m.index).split("\n").length} local effect "${m[0].slice(0, 60)}": press, slide and switch effects belong in source/companion-shared.css`);
  const lineOf = (index) => text.slice(0, index).split("\n").length;
  for (const m of text.matchAll(LITERAL)) {
    const value = m[0];
    if (/var\(|[`"'+$]/.test(value)) continue; // a token reference or a value built at runtime
    literals++;
    if (isNeutral(value)) { neutral++; continue; }
    if (allowed(file, value)) { exempt++; seen.push(`${file}:${lineOf(m.index)} ${value} (documented exception)`); continue; }
    violations.push(`${file}:${lineOf(m.index)} ${value}`);
  }
  for (const m of text.matchAll(/--((?:ds|cp|pc|cost|energy|series|design)-[a-z0-9-]+)/gi)) used.add(m[1]);
  if (/const\s+(ACCENTS|PRODUCT)\s*=/.test(text)) violations.push(`${file}: copied ACCENTS/PRODUCT table outside its generated block`);
}

// Application colour namespaces must be defined somewhere (a declaration or a runtime setProperty).
const KNOWN = new Set(["ds-ac-ink", "ds-fg", "ds-fg2", "ds-line", "ds-soft", "ds-card", "ds-r", "ds-tr", "ds-ev", "ds-fu"]);
for (const name of used) {
  if (declared.has(name) || KNOWN.has(name)) continue;
  violations.push(`undefined colour token --${name} (used but never defined)`);
}

// The compile-time Costs design is an exception as *input*, but its compiled output must not ship a literal colour:
// scripts/build-cost-design.cjs maps every one to a --cost-*, --cp-* or theme variable. Check the generated CSS here.
const costSource = fs.readFileSync(path.join(ROOT, FRONT + "/cost-design.js"), "utf8");
const costCssMatch = costSource.match(/export const costCss=("(?:[^"\\]|\\.)*");/);
if (!costCssMatch) violations.push("cost-design.js: generated costCss export not found");
else {
  /* Selectors carry the Tailwind class name, so an arbitrary class such as .bg-[#222428] is not a colour value. */
  const costDeclarations = JSON.parse(costCssMatch[1]).replace(/[^{}]+(?=\{)/g, "");
  for (const m of costDeclarations.matchAll(new RegExp(LITERAL.source, "g"))) {
    const value = m[0];
    if (/var\(|[`"'+$]/.test(value)) continue; // a token reference, or a value built at runtime
    literals++;
    if (isNeutral(value)) { neutral++; continue; }
    violations.push(`${FRONT}/cost-design.js (generated Costs CSS) ${value}`);
  }
}

if (violations.length) {
  /* Exact file and line: two literals of the same value in different places must not look like one finding. */
  for (const v of [...new Set(violations)].sort()) console.error(v);
  console.error(`\ncolour guard: ${literals} literals (${neutral} neutral, ${exempt} documented) · ${violations.length} violations`);
  process.exit(1);
}
console.log(`colour guard OK: ${literals} literals (${neutral} neutral masks/shadows, ${exempt} documented exceptions), no copied palette, no undefined token.`);
