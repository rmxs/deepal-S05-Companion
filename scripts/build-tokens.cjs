// Writes source/colour-tokens.json into every place that must not keep its own copy:
// status colours (--ds-*/--cost-*), feature tones (--pc-*), chart series (--series-*),
// the shared interface tokens (--cp-*), the accent table and the Control Center tables.
// `node scripts/build-tokens.cjs --check` changes nothing and exits 1 when a block differs.
const fs = require("fs");
const front = "custom_components/deepal_companion/frontend/";
const tokens = JSON.parse(fs.readFileSync("source/colour-tokens.json", "utf8"));
const names = ["ok", "warn", "warnlock", "bad", "info"];
const comma = (n) => tokens[n].join(",");
const space = (n) => tokens[n].join(" ");
// The default accent (the first entry, green) is the card's default theme colour.
const A0 = tokens.accents[0];
const accentDefaults = () => [`--ds-ac: ${A0.dark.join(",")};`, `--ds-ac-sp: ${A0.dark.join(" ")};`, `--ds-ac-ink: ${A0.ink.join(",")};`, "--ds-ac-rot: 0deg;", "--ds-ac-sat: 1;"];
const accentsJs = () => "const ACCENTS = [\n" + tokens.accents.map((a) => "  " + JSON.stringify([a.id, a.label, a.dark.join(","), a.light.join(","), a.ink.join(","), a.inkLight.join(","), a.hue].concat(a.sat === undefined ? [] : [a.sat])).replaceAll('","', '", "').replace('["', '["') + ",").join("\n") + "\n];\n/* An accent that keeps its bright shade on a light theme (green) is too light under the white switch knob: this one is used there. */\nconst SWITCH_LIGHT = " + JSON.stringify(tokens.onLight.ok.join(",")) + ";";
// Accent table for the Control Center, keyed by id: [dark, light] RGB triplets (its own code reads ACCENTS.green[0]).
const accentCopy = () => "const ACCENTS = {\n" + Object.keys(tokens.accents).map((i) => {
  const a = tokens.accents[i];
  return `  ${JSON.stringify(a.id)}: [[${a.dark.join(", ")}], [${a.light.join(", ")}]]`;
}).join(",\n") + ",\n};";
// Feature-family tones: [dark triplet, light triplet] per product family. Fixed identity colours, never the accent.
const productCopy = () => "const PRODUCT = {\n" + Object.entries(tokens.product).map(([k, p]) => `  ${k}: [[${p[0].join(", ")}], [${p[1].join(", ")}]]`).join(",\n") + ",\n};";
const seriesVars = () => Object.entries(tokens.series).map(([k, [light, dark]]) => `--series-${k}:light-dark(${light},${dark});`).join("");
// Shared interface tokens (--cp-*): the same definition in the card and in the panel, so one element looks the same on every page.
const cpTokens = () => {
  const ac = `var(--ds-ac,var(--ds-ok,${comma("ok")}))`;
  const product = Object.entries(tokens.product).map(([k, p]) => `--pc-${k}:${p[0].join(",")};`).join("");
  return `--cp-accent:rgb(${ac});--cp-on-bg:rgba(${ac},.12);--cp-on-line:rgba(${ac},.45);--cp-off-bg:rgba(var(--rgb-primary-text-color,255,255,255),.04);--cp-off-line:var(--divider-color,rgba(127,127,127,.25));--cp-on-edge:color-mix(in srgb,rgb(${ac}) var(--cp-edge-keep,100%),var(--primary-text-color,currentColor));--cp-accent-text:color-mix(in srgb,rgb(${ac}) var(--cp-accent-keep,100%),var(--primary-text-color,currentColor));--cp-muted-text:color-mix(in srgb,var(--secondary-text-color,currentColor) var(--cp-muted-keep,100%),var(--primary-text-color,currentColor));--cp-track:color-mix(in srgb,var(--primary-text-color,#fff) var(--cp-track-mix,49%),transparent);--cp-figure:var(--primary-text-color);--cp-ink:rgb(var(--ds-ac-ink,16,21,18));--cp-sw-knob:var(--primary-text-color,#fff);--cp-sw-knob-on:var(--cp-ink);${product}${seriesVars()}--cp-scrim:${tokens.scrim};--cp-shadow:${tokens.shadow};--cp-press:.965;--cp-spring:cubic-bezier(.2,.9,.3,1.25);--cp-sw-w:44px;--cp-sw-h:24px;--cp-sw-k:20px;--cp-block-r:20px;--cp-block-p:16px;--cp-block-bg:var(--ha-card-background,var(--card-background-color,#1c1c1e));--cp-item-r:14px;--cp-item-p:12px;--cp-ctl-h:44px;--cp-ctl-r:12px;--cp-x:32px;--cp-sheet-r:26px;--cp-sheet-p:16px;`;
};
// The card's windows on a light theme: status colours and the default green are written in the darker onLight shades, so text in
// them is readable on white. The card's own face keeps its colours. Tokens built from --ds-ac are declared again, because a
// custom property is resolved where it is declared.
const lightWindow = () => {
  const box = "ha-card[data-scheme=light] .box", ac = tokens.onLight.ok;
  const again = cpTokens().split(/;(?=--)/).filter((d) => /^--cp-(accent|on-|ink|sw-knob-on)/.test(d)).join(";");
  const status = names.map((n) => `--ds-${n}:${tokens.onLight[n].join(",")};--ds-${n}-sp:${tokens.onLight[n].join(" ")};`).join("");
  const product = Object.entries(tokens.product).map(([k, p]) => `--pc-${k}:${p[1].join(",")};`).join("");
  return `${box}{${status}${product}}ha-card[data-scheme=light][data-ac=${A0.id}] .box{--ds-ac:${ac.join(",")};--ds-ac-sp:${ac.join(" ")};--cost-ac:${ac.join(" ")};--ds-ac-ink:255,255,255;${again};}`;
};
const LIGHT_BLOCK = /\/\*lightwindow:begin\*\/[\s\S]*?\/\*lightwindow:end\*\//g;
const SITES = [
  // Card: comma form for rgba(var(--ds-x), a) and space form for rgb(var(--design-x) / a).
  { file: "source/card.js", render: () => names.map((n) => `--ds-${n}: ${comma(n)};`).concat(names.map((n) => `--ds-${n}-sp: ${space(n)};`)).concat(accentDefaults()).join(" ") },
  { file: front + "companion-panel.css", render: () => names.map((n) => `--ds-${n}:${comma(n)};`).concat(names.map((n) => `--ds-${n}-sp:${space(n)};`)).join("") },
  { file: front + "companion-cost-design.js", render: () => names.map((n) => `--cost-${n}:${space(n)};`).join("") + `--cost-ac:${space("ok")};` },
];
// Shared interface rules (press, switches, selected states, blocks): source/companion-shared.css, copied into every style root.
const sharedCss = () => fs.readFileSync("source/companion-shared.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
const UI_BLOCK = /\/\*ui:begin\*\/[\s\S]*?\/\*ui:end\*\//g;
const UI_SITES = [
  { file: "source/card.js", js: true },
  { file: front + "companion-panel.css", js: false },
];
const CP_BLOCK = /\/\*cp:begin\*\/[\s\S]*?\/\*cp:end\*\//g;
const BLOCK = /\/\*tokens:begin\*\/[\s\S]*?\/\*tokens:end\*\//g;
const ACC_BLOCK = /\/\*accents:begin\*\/[\s\S]*?\/\*accents:end\*\//g;
const ACC_COPY_BLOCK = /\/\*accentcopy:begin\*\/[\s\S]*?\/\*accentcopy:end\*\//g;
const PRODUCT_BLOCK = /\/\*product:begin\*\/[\s\S]*?\/\*product:end\*\//g;
const check = process.argv.includes("--check");
let drift = 0;
const write = (file, text, next, label) => {
  if (next === text) return;
  drift++;
  if (check) console.error(`Colour tokens out of date in ${file}${label ? " (" + label + ")" : ""}`);
  else fs.writeFileSync(file, next);
};
for (const site of SITES) {
  const text = fs.readFileSync(site.file, "utf8");
  const found = text.match(BLOCK) || [];
  if (found.length !== 1) throw new Error(`${site.file}: expected exactly one tokens block, found ${found.length}`);
  let next = text.replace(BLOCK, () => `/*tokens:begin*/${site.render()}/*tokens:end*/`);
  if (site.file === "source/card.js" || site.file === front + "companion-panel.css") {
    if ((text.match(CP_BLOCK) || []).length !== 1) throw new Error(`${site.file}: expected exactly one cp block`);
    /* the card (also as the live preview inside the panel) never takes the panel's contrast values */
    const own = site.file === "source/card.js" ? "--cp-ink-keep:100%;--cp-accent-keep:100%;--cp-muted-keep:100%;--cp-track-mix:49%;--cp-edge-keep:100%;" : "";
    next = next.replace(CP_BLOCK, () => `/*cp:begin*/${own}${cpTokens()}/*cp:end*/`);
  }
  if (site.file === "source/card.js") {
    if ((text.match(ACC_BLOCK) || []).length !== 1) throw new Error("source/card.js: expected exactly one accents block");
    if ((text.match(LIGHT_BLOCK) || []).length !== 1) throw new Error("source/card.js: expected exactly one light window block");
    next = next.replace(LIGHT_BLOCK, () => `/*lightwindow:begin*/${lightWindow()}/*lightwindow:end*/`);
    next = next.replace(ACC_BLOCK, () => `/*accents:begin*/${accentsJs()}/*accents:end*/`);
  }
  write(site.file, text, next);
}
// The Control Center keeps no copy of the accent or feature-tone tables; both are generated here.
for (const [file, re, render, label] of [
  [front + "companion-control-center.js", ACC_COPY_BLOCK, accentCopy, "accent table"],
  [front + "companion-control-center.js", PRODUCT_BLOCK, productCopy, "feature tones"],
]) {
  const text = fs.readFileSync(file, "utf8");
  if ((text.match(re) || []).length !== 1) throw new Error(`${file}: expected exactly one ${label} block`);
  write(file, text, text.replace(re, () => `/*${label === "accent table" ? "accentcopy" : "product"}:begin*/${render()}/*${label === "accent table" ? "accentcopy" : "product"}:end*/`), label);
}
for (const site of UI_SITES) {
  const text = fs.readFileSync(site.file, "utf8");
  if ((text.match(UI_BLOCK) || []).length !== 1) throw new Error(`${site.file}: expected exactly one ui block`);
  const css = sharedCss();
  if (site.js && /[`$]/.test(css)) throw new Error("source/companion-shared.css must not contain ` or $");
  write(site.file, text, text.replace(UI_BLOCK, () => `/*ui:begin*/${site.js ? JSON.stringify(css) : css}/*ui:end*/`), "shared rules");
}
if (check && drift) process.exit(1);
console.log(check ? "Colour tokens match source/colour-tokens.json." : `Colour tokens written (${drift} file(s) changed).`);
