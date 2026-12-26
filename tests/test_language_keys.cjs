// Static language guardrails (plain node, no browser). Run: node tests/test_language_keys.cjs
// Pass: node tests/test_language_keys.cjs --update-known   (rewrites tests/language_known_missing.json; review the diff)
// 1) The four card dictionaries (de, el, es, it) have identical key sets.
// 2) Every literal key used with T('...'), this.t('...') or panel.t('...') in source/*.js and frontend/*.js exists in at
//    least one dictionary. Known misses (English-only text such as units or brand names) are a ratchet stored in
//    tests/language_known_missing.json: only NEW misses fail the test.
// 2b) The Sessions page, the Deleted charges dialog and the charge dialogs are stricter: every string they pass to the
//    translator exists in ALL four languages (no known-miss list), and their plain English is not written into the markup.
// 3) translations/en.json and strings.json describe the same keys and values. Reported, never failing.
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const COMP = path.join(ROOT, "custom_components", "deepal_companion");
const LANG_DIR = path.join(COMP, "frontend", "lang");
const FRONT = path.join(COMP, "frontend");
const SOURCE = path.join(ROOT, "source");
const KNOWN_FILE = path.join(__dirname, "language_known_missing.json");
const CODES = ["de", "el", "es", "it"];
const PRINT_LIMIT = 30, PARITY_LIMIT = 20;
const updateKnown = process.argv.includes("--update-known");
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
let failed = false;

// Load the dictionaries the same way the language audit does: the file sets window.__DEEPAL_COMPANION_LANGS[code].dict.
const mileTables = {};
function loadDicts() {
  const out = {};
  for (const code of CODES) {
    const ctx = { window: {} };
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(LANG_DIR, code + ".js"), "utf8"), ctx, { filename: code + ".js" });
    out[code] = ctx.window.__DEEPAL_COMPANION_LANGS[code].dict;
    mileTables[code] = ctx.window.__DEEPAL_COMPANION_LANGS[code].miles || {};
  }
  return out;
}

// 1) Key-set parity
const dicts = loadDicts();
const union = new Set();
for (const code of CODES) for (const key of Object.keys(dicts[code])) union.add(key);
console.log(`dictionary keys: ${union.size} (union); per language: ${CODES.map((c) => `${c}=${Object.keys(dicts[c]).length}`).join(" ")}`);
let parityFailed = false;
for (const code of CODES) {
  const missing = [...union].filter((key) => !has(dicts[code], key));
  if (!missing.length) continue;
  failed = true; parityFailed = true;
  console.log(`FAIL parity: ${code} is missing ${missing.length} key(s)`);
  for (const key of missing.slice(0, PARITY_LIMIT)) console.log(`   ${JSON.stringify(key)}`);
  if (missing.length > PARITY_LIMIT) console.log(`   ... ${missing.length - PARITY_LIMIT} more`);
}
if (!parityFailed) console.log("PASS parity: the four dictionaries have identical key sets");

// 1b) One word per unit. The card also derives a lower-case copy of every key ("Km" -> "km", "Bar" -> "bar"), so a unit
//     needs a value that is still the unit; Greek uses only "km", "\u03bb\u03b5\u03c0." and "\u03ce." (never \u03c7\u03bb\u03bc, \u03bb or \u03c9).
for (const code of CODES) for (const unit of ["km", "bar"]) {
  const lower = (s) => s[0].toLowerCase() + s.slice(1), up = unit[0].toUpperCase() + unit.slice(1);
  const shown = has(dicts[code], unit) ? dicts[code][unit] : has(dicts[code], up) ? lower(dicts[code][up]) : unit;
  if (shown !== unit) { failed = true; console.log(`FAIL unit: ${code} shows "${unit}" as ${JSON.stringify(shown)}`); }
}
for (const [key, value] of Object.entries(dicts.el)) {
  if (!/(?<![\p{L}\p{N}_:])(?:[\u03a7\u03c7]\u03bb\u03bc|[\u03bb\u03c9]|\u03ce(?!\.)|\u03bb\u03b5\u03c0(?!\.))(?![\p{L}\p{N}_:])|\}(?:[\u03bb\u03c9]|\u03ce(?!\.))(?!\p{L})/u.test(value)) continue;
  failed = true; console.log(`FAIL unit: el ${JSON.stringify(key)} mixes unit words: ${JSON.stringify(value)}`);
}

// 1c) A car that counts miles (haUnits in source/ui/formatters.js): "km" becomes "mi" by itself, a sentence with the word needs its own
//     wording in `miles`. The four tables have the same keys, and after both steps no kilometre is left in any text still in use.
const KM_WORD = /kilomet|kilóm|quilom|χιλιομ|χιλιόμ|κιλομετ|chilom|contachil|(?<![\p{L}\p{N}_])km(?![\p{L}\p{N}_])/iu;
const formatters = fs.readFileSync(path.join(SOURCE, "ui", "formatters.js"), "utf8");
const inMiles = vm.runInNewContext(`(${/function inMiles\(text\) \{[\s\S]*?\n\}/.exec(formatters)[0]})`);
const mileWords = vm.runInNewContext(`(${/const MILE_WORDS = (\{[\s\S]*?\n\});/.exec(formatters)[1]})`);
const mileKeys = new Set(CODES.flatMap((code) => Object.keys(mileTables[code]))), mileFailures = [];
/* Never shown on a miles car: old keys no page reads any more, and the notes of the European schedule (a miles car follows the UK one). */
const KM_ONLY = new Set(["Total mileage", "Due mileage", "Remaining kilometres", "Custom mileage interval (km)", "Mileage source", "Fuel mileage", "Fuel mileage sensor", "Fuel mileage at service", "Next due mileage",
  "Enter a valid mileage", "Enter a valid kilometres", "Show Odometer", "Current mileage", "Total odometer", "Odometer, fuel, charging, etc.",
  "Worked out from the kilometres you drove and the battery used on {0} days. The car's own figure is the battery level times a fixed factor."]);
for (const code of CODES) {
  for (const key of [...mileKeys, ...Object.keys(mileWords)]) if (!has(mileTables[code], key)) mileFailures.push(`${code} has no miles wording for ${JSON.stringify(key)}`);
  for (const key of Object.keys(mileTables[code])) if (!has(dicts[code], key)) mileFailures.push(`${code}: ${JSON.stringify(key)} is not in the dictionary`);
  for (const key of Object.keys(dicts[code])) {
    const text = mileTables[code][key] ?? inMiles(dicts[code][key]);
    if (KM_WORD.test(text) && !KM_ONLY.has(key)) mileFailures.push(`${code} ${JSON.stringify(key)} still reads ${JSON.stringify(text)}`);
  }
}
for (const key of union) if (KM_WORD.test(mileWords[key] ?? inMiles(key)) && !KM_ONLY.has(key)) mileFailures.push(`en ${JSON.stringify(key)} still names a kilometre`);
if (mileFailures.length) { failed = true; for (const text of new Set(mileFailures)) console.log("FAIL miles: " + text); }
else console.log(`PASS miles: ${mileKeys.size} sentences have their own wording in 4 languages; no other text names a kilometre on a miles car`);

// 2) Literal keys used in code and missing from every dictionary
const files = [
  ...fs.readdirSync(SOURCE).filter((f) => f.endsWith(".js")).map((f) => path.join(SOURCE, f)),
  ...fs.readdirSync(FRONT).filter((f) => f.endsWith(".js")).map((f) => path.join(FRONT, f)),
];
// T('..') / T("..") / this.t(..) / panel.t(..) where the literal is the whole argument (followed by , or )).
const CALL = /(?<![\w$.])(?:T|this\.t|panel\.t|(?:[\w$]+\.)?U\.t|this\._(?:range|car)Units\(\)\.t)\(\s*(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)')(?=\s*[,)])/g;
const unescape = (raw) => raw.replace(/\\(.)/g, (m, c) => ({ n: "\n", t: "\t" })[c] ?? c);
const firstSeen = new Map();
for (const file of files) {
  const text = fs.readFileSync(file, "utf8");
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  for (const match of text.matchAll(CALL)) {
    const key = unescape(match[1] ?? match[2] ?? "");
    if (!key || union.has(key) || firstSeen.has(key)) continue;
    const line = text.slice(0, match.index).split("\n").length;
    firstSeen.set(key, `${rel}:${line}`);
  }
}
const misses = [...firstSeen.keys()].sort();
const knownList = fs.existsSync(KNOWN_FILE) ? JSON.parse(fs.readFileSync(KNOWN_FILE, "utf8")) : [];
const known = new Set(knownList);
if (updateKnown) {
  fs.writeFileSync(KNOWN_FILE, JSON.stringify(misses, null, 2) + "\n", "utf8");
  console.log(`wrote ${misses.length} known miss(es) to ${path.relative(ROOT, KNOWN_FILE)}`);
}
const newMisses = misses.filter((key) => !known.has(key));
const fixedSince = knownList.filter((key) => union.has(key));
console.log(`literal keys without a translation: ${misses.length} (known: ${misses.length - newMisses.length}, new: ${newMisses.length})`);
for (const key of misses.slice(0, PRINT_LIMIT)) console.log(`   ${known.has(key) ? "[known]" : "[NEW]  "} ${JSON.stringify(key)}  ${firstSeen.get(key)}`);
if (misses.length > PRINT_LIMIT) console.log(`   ... ${misses.length - PRINT_LIMIT} more`);
if (fixedSince.length) console.log(`note: ${fixedSince.length} known miss(es) now have a translation; rerun with --update-known to shrink the list`);
if (!updateKnown && newMisses.length) {
  failed = true;
  console.log(`FAIL misses: ${newMisses.length} new key(s) without a translation in de/el/es/it (add them to the lang files)`);
  for (const key of newMisses.slice(0, PARITY_LIMIT)) console.log(`   NEW ${JSON.stringify(key)}  ${firstSeen.get(key)}`);
} else if (!updateKnown) console.log("PASS misses: no new literal key lacks a translation");

// 2b) Sessions page, Deleted charges and charge dialogs: translated in all four languages, never in the known-miss list
const strict = new Set(["{0} day left", "{0} days left"]);
for (const [file, pattern] of [["companion-cost-design.js", /panel\.t\('((?:[^'\\]|\\.)*)'/g], ["companion-panel.js", /this\.t\('((?:[^'\\]|\\.)*)'/g], ["charging-curve.js", /\btr\('((?:[^'\\]|\\.)*)'/g]])
  for (const match of fs.readFileSync(path.join(FRONT, file), "utf8").matchAll(pattern)) strict.add(match[1].replace(/\\'/g, "'"));
const strictFailures = [];
for (const code of CODES) for (const key of strict) if (!(has(dicts[code], key) && dicts[code][key])) strictFailures.push(`missing ${code} translation: ${JSON.stringify(key)}`);
const panelText = fs.readFileSync(path.join(FRONT, "companion-panel.js"), "utf8"), costText = fs.readFileSync(path.join(FRONT, "companion-cost-design.js"), "utf8");
for (const raw of [">Export JSON<", ">Database backup<", ">Import older Recorder charges<", ">All charging profiles<", ">Not set<", ">Load more<"])
  if (panelText.includes(raw) || costText.includes(raw)) strictFailures.push(`untranslated markup: ${raw}`);
for (const raw of ["confirmDialog('Delete this charge?'", "status('Charge deleted.", "'Charging charts could not be loaded.'"])
  if (panelText.includes(raw) && !panelText.includes("this.t(" + raw.slice(raw.indexOf("'")))) strictFailures.push(`untranslated text: ${raw}`);
if (strict.size < 50) strictFailures.push(`only ${strict.size} strings were found: the patterns no longer match the code`);
if (strictFailures.length) { failed = true; for (const text of strictFailures) console.log("FAIL charges: " + text); }
else console.log(`PASS charges: session list, deleted charges and charge dialogs use translated text (${strict.size} strings in 4 languages)`);

// 3) translations/en.json and strings.json parity (report only)
const stringsFile = path.join(COMP, "strings.json"), enFile = path.join(COMP, "translations", "en.json");
if (fs.existsSync(stringsFile) && fs.existsSync(enFile)) {
  const flat = (value, prefix = "", out = new Map()) => {
    if (value && typeof value === "object" && !Array.isArray(value)) for (const [k, v] of Object.entries(value)) flat(v, prefix ? `${prefix}.${k}` : k, out);
    else out.set(prefix, JSON.stringify(value));
    return out;
  };
  const a = flat(JSON.parse(fs.readFileSync(stringsFile, "utf8"))), b = flat(JSON.parse(fs.readFileSync(enFile, "utf8")));
  const differ = [...new Set([...a.keys(), ...b.keys()])].sort().filter((k) => a.get(k) !== b.get(k));
  if (!differ.length) console.log("PASS en.json: translations/en.json matches strings.json");
  else {
    console.log(`REPORT en.json differs from strings.json at ${differ.length} key(s) (not failing; regenerate en.json from strings.json if that is the intent):`);
    for (const k of differ.slice(0, PARITY_LIMIT)) console.log(`   ${k}: strings=${a.get(k) ?? "(absent)"} en=${b.get(k) ?? "(absent)"}`);
  }
} else console.log("skip en.json: strings.json or translations/en.json is missing");

if (failed) { console.log("RESULT: FAIL"); process.exitCode = 1; }
else console.log("RESULT: PASS");
