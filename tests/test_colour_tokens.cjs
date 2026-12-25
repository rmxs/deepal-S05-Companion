// Drift test for the single colour-token source (source/colour-tokens.json).
// 1) every generated block matches the token file, 2) no status colour is defined outside a block,
// 3) literal fallbacks in var(--x-ok, R G B) use the token value, in the comma or space format of that namespace.
const fs = require("fs"), cp = require("child_process"), assert = require("assert");
const front = "custom_components/deepal_companion/frontend";
const tokens = JSON.parse(fs.readFileSync("source/colour-tokens.json", "utf8"));
const names = ["ok", "warn", "bad", "info"];
for (const n of names) assert(Array.isArray(tokens[n]) && tokens[n].length === 3 && tokens[n].every((v) => Number.isInteger(v) && v >= 0 && v <= 255), `token ${n} must be [R,G,B]`);

// 1) generated blocks are current
cp.execFileSync(process.execPath, ["scripts/build-tokens.cjs", "--check"], { stdio: "inherit" });

// Files that may hold style text: sources and directly edited frontend files (generated bundles are covered by the build).
const generated = new Set(["companion-card.js", "cost-design.js"]);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(d + "/" + e.name) : [d + "/" + e.name]));
const files = [...walk("source"), ...fs.readdirSync(front).map((f) => front + "/" + f)]
  .filter((f) => /\.(js|css|html)$/.test(f) && !generated.has(f.split("/").pop()) && !f.includes("/energy/") && !f.includes("/lang/"));
const BLOCK = /\/\*tokens:begin\*\/[\s\S]*?\/\*tokens:end\*\//g;
// A definition has a literal value; an alias such as --design-bad: var(--ds-bad-sp) only points at the token.
const DECL = /--(ds|cost|design)-(ok|warn|bad|info|ac)(-sp)?\s*:(?!\s*var\()/;
const FALLBACK = /var\(\s*--(ds|cost|design)-(ok|warn|bad|info|ac)(-sp)?\s*,\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)\s*\)/g;
// The card's light windows carry their own darker status colours; build-tokens.cjs --check above proves the block equals `onLight`.
const LIGHT = /\/\*lightwindow:begin\*\/[\s\S]*?\/\*lightwindow:end\*\//g;
const problems = [];
let blocks = 0, fallbacks = 0; const lightBlocks = [];
for (const f of files) {
  const text = fs.readFileSync(f, "utf8");
  blocks += (text.match(BLOCK) || []).length;
  if (LIGHT.test(text)) lightBlocks.push(f); LIGHT.lastIndex = 0;
  const outside = text.replace(BLOCK, "").replace(LIGHT, "");
  // 2) no definition outside a generated block
  if (DECL.test(outside)) problems.push(`${f}: status colour defined outside a tokens block`);
  // 3) literal fallbacks equal the token value
  for (const m of outside.matchAll(FALLBACK)) {
    fallbacks++;
    const want = m[2] === "ac" ? tokens.accents[0].dark : tokens[m[2]], got = [m[4], m[5], m[6]].map(Number);
    if (want.join() !== got.join()) problems.push(`${f}: fallback for --${m[1]}-${m[2]} is ${got.join(" ")}, token is ${want.join(" ")}`);
  }
}
// 4) A chart-series literal fallback must equal the token pair it duplicates (Energy sheet renders alone).
const SERIES_FALLBACK = /var\(\s*--series-([a-z]+)\s*,\s*light-dark\(\s*(#[0-9a-f]{3,8})\s*,\s*(#[0-9a-f]{3,8})\s*\)\s*\)/gi;
let seriesFallbacks = 0;
for (const f of files) {
  const text = fs.readFileSync(f, "utf8");
  for (const m of text.matchAll(SERIES_FALLBACK)) {
    seriesFallbacks++;
    const want = tokens.series[m[1]];
    if (!want) problems.push(`${f}: fallback for --series-${m[1]}, but the token file has no such series`);
    else if (want[0].toLowerCase() !== m[2].toLowerCase() || want[1].toLowerCase() !== m[3].toLowerCase())
      problems.push(`${f}: fallback for --series-${m[1]} is ${m[2]}/${m[3]}, token is ${want[0]}/${want[1]}`);
  }
}
assert(seriesFallbacks > 0, "expected at least one chart-series fallback");
assert.deepStrictEqual(lightBlocks, ["source/card.js"], "only the card has a light window block");
assert.strictEqual(blocks, 3, `expected 3 generated blocks, found ${blocks}`);
assert.deepStrictEqual(problems, [], "\n" + problems.join("\n"));
console.log(`Colour token drift test passed (${blocks} blocks, ${fallbacks} status fallbacks, ${seriesFallbacks} series fallbacks checked).`);
