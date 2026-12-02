// Build tooling: generated files are written only when their bytes change, and the frontend .js/.gz pass keeps its
// contract (LF line endings, current .gz for every .js, orphan .js.gz removed). Uses the real helpers from
// scripts/build.cjs in a temporary folder, then runs the real design helper scripts and the complete build on a temporary
// copy of the project; it never touches the project's own files. Run: node tests/test_build_incremental.cjs
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path"), z = require("zlib"), cp = require("child_process");
const {writeIfChanged, finishFrontend, writes, expandIncludes} = require("../scripts/build.cjs");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "deepal-build-incremental-"));
const old = new Date("2020-01-01T00:00:00Z");
const age = (file) => { fs.utimesSync(file, old, old); return fs.statSync(file).mtimeMs; };
let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepStrictEqual(actual, expected, message); checks++; };
try {
  const f = path.join(tmp, "out.json");
  // Missing output is created.
  eq(writeIfChanged(f, '{"a": 1}'), true, "a missing file is written");
  eq(fs.readFileSync(f, "utf8"), '{"a": 1}', "the new file has the intended content");
  // Identical content: not written, timestamp kept.
  let before = age(f);
  eq(writeIfChanged(f, '{"a": 1}'), false, "identical content is not written");
  eq(fs.statSync(f).mtimeMs, before, "an unchanged file keeps its timestamp");
  eq(writeIfChanged(f, Buffer.from('{"a": 1}')), false, "a Buffer with the same bytes is not written");
  // Same size, different bytes.
  eq(writeIfChanged(f, '{"a": 2}'), true, "same-size different content is written");
  eq(fs.readFileSync(f, "utf8"), '{"a": 2}', "the changed content is on disk");
  // Empty files.
  const e = path.join(tmp, "empty.txt");
  eq(writeIfChanged(e, ""), true, "an empty missing file is created");
  eq(fs.statSync(e).size, 0, "it is empty");
  before = age(e);
  eq(writeIfChanged(e, ""), false, "empty over empty is not written");
  eq(fs.statSync(e).mtimeMs, before, "the empty file keeps its timestamp");
  eq(writeIfChanged(e, "x"), true, "content over an empty file is written");
  eq(writeIfChanged(e, ""), true, "empty over content is written");
  eq(fs.statSync(e).size, 0, "the file is empty again");
  // UTF-8 text is compared as UTF-8 bytes.
  const u = path.join(tmp, "utf8.js");
  eq(writeIfChanged(u, "const t = \"Ενημέρωση · Ladezustand – 😀\";\n"), true, "UTF-8 text is written");
  eq(writeIfChanged(u, "const t = \"Ενημέρωση · Ladezustand – 😀\";\n"), false, "the same UTF-8 text is not rewritten");
  eq(writeIfChanged(u, "const t = \"Ενημέρωση · Ladezustand – 😁\";\n"), true, "one changed character is written");
  // Line endings are part of the bytes.
  eq(writeIfChanged(u, "a\r\nb\r\n"), true, "CRLF content replaces LF content");
  eq(writeIfChanged(u, "a\nb\n"), true, "LF content replaces CRLF content");
  // Errors other than a missing file are thrown, not treated as missing.
  const dir = path.join(tmp, "a-directory");
  fs.mkdirSync(dir);
  assert.throws(() => writeIfChanged(dir, "x"), (error) => error.code === "EISDIR" || error.code === "EPERM" || error.code === "EACCES", "reading a directory fails");
  checks++;
  assert.throws(() => writeIfChanged(path.join(tmp, "no-such-dir", "f.js"), "x"), {code: "ENOENT"}, "a write into a missing folder fails");
  checks++;
  ok(writes.written > 0 && writes.unchanged > 0, "the build counts written and unchanged files");

  // Frontend pass on a small frontend folder.
  const front = path.join(tmp, "frontend");
  fs.mkdirSync(path.join(front, "lang"), {recursive: true});
  const js = (name) => path.join(front, name);
  fs.writeFileSync(js("good.js"), "export const a = 1;\n");
  fs.writeFileSync(js("good.js.gz"), z.gzipSync(Buffer.from("export const a = 1;\n")));
  fs.writeFileSync(js("crlf.js"), "export const b = 2;\r\nexport const c = 3;\r\n");
  fs.writeFileSync(js("crlf.js.gz"), z.gzipSync(Buffer.from("export const b = 2;\r\nexport const c = 3;\r\n")));
  fs.writeFileSync(js("missing-gz.js"), "export const d = 4;\n");
  fs.writeFileSync(js("corrupt.js"), "export const e = 5;\n");
  fs.writeFileSync(js("corrupt.js.gz"), "this is not gzip");
  fs.writeFileSync(js("stale.js"), "export const f = 6;\n");
  fs.writeFileSync(js("stale.js.gz"), z.gzipSync(Buffer.from("export const f = 0;\n")));
  fs.writeFileSync(js("lang/de.js"), "export default {};\n");
  fs.writeFileSync(js("lang/de.js.gz"), z.gzipSync(Buffer.from("export default {};\n")));
  fs.writeFileSync(js("orphan.js.gz"), z.gzipSync(Buffer.from("old")));
  fs.writeFileSync(js("lang/orphan.js.gz"), z.gzipSync(Buffer.from("old")));
  fs.writeFileSync(js("styles.css.gz"), z.gzipSync(Buffer.from("a{}")));
  fs.writeFileSync(js("notes.js.gz.bak"), "keep");
  const all = () => fs.readdirSync(front, {recursive: true}).map((p) => p.split(path.sep).join("/")).filter((p) => fs.statSync(js(p)).isFile()).sort();
  const stamps = {};
  for (const p of all()) stamps[p] = age(js(p));
  finishFrontend(front);
  const changed = all().filter((p) => fs.statSync(js(p)).mtimeMs !== stamps[p]).sort();
  eq(changed, ["corrupt.js.gz", "crlf.js", "crlf.js.gz", "missing-gz.js.gz", "stale.js.gz"], "only the files that need new bytes are written");
  eq(fs.readFileSync(js("crlf.js"), "utf8"), "export const b = 2;\nexport const c = 3;\n", "CRLF is normalised to LF");
  ok(!fs.existsSync(js("orphan.js.gz")) && !fs.existsSync(js("lang/orphan.js.gz")), "a .js.gz without its .js is removed, also in subfolders");
  ok(fs.existsSync(js("styles.css.gz")) && fs.existsSync(js("notes.js.gz.bak")), "other files are never removed");
  for (const p of all().filter((p) => p.endsWith(".js"))) {
    ok(z.gunzipSync(fs.readFileSync(js(p + ".gz"))).equals(fs.readFileSync(js(p))), p + ": the .gz matches the .js");
  }
  // A second pass with nothing changed writes nothing.
  for (const p of all()) stamps[p] = age(js(p));
  const writtenBefore = writes.written;
  finishFrontend(front);
  eq(writes.written - writtenBefore, 0, "a repeated pass writes no file");
  eq(all().filter((p) => fs.statSync(js(p)).mtimeMs !== stamps[p]), [], "a repeated pass keeps every timestamp");
  // An edited .js gets a new .gz in the next pass.
  fs.writeFileSync(js("good.js"), "export const a = 10;\n");
  finishFrontend(front);
  ok(z.gunzipSync(fs.readFileSync(js("good.js.gz"))).equals(fs.readFileSync(js("good.js"))), "an edited .js gets a new .gz");

  // Card source fragments: verbatim at the marker, each once, static CSS only, no nesting, no orphan file.
  const src = path.join(tmp, "src");
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(src, rel)), {recursive: true}); fs.writeFileSync(path.join(src, rel), text); };
  put("styles/a.css", ".a { b:1; }\n"); put("core/d.js", "const D = 1;\n");
  const card = "const CSS = `\n${X}/*@include styles/a.css*/\n`;\n/*@include core/d.js*/\nconst E = 2;\n";
  eq(expandIncludes(card, src), "const CSS = `\n${X}.a { b:1; }\n`;\nconst D = 1;\nconst E = 2;\n", "fragments go back verbatim at their markers");
  eq(expandIncludes(card.replace(/\n/g, "\r\n"), src), "const CSS = `\r\n${X}.a { b:1; }\n`;\r\nconst D = 1;\nconst E = 2;\r\n", "a CRLF marker line is expanded too");
  assert.throws(() => expandIncludes(card + "/*@include core/d.js*/\n", src), /included twice/); checks++;
  assert.throws(() => expandIncludes("/*@include core/d.js*/\n", src), /not included.*styles\/a\.css/); checks++;
  assert.throws(() => expandIncludes(card + "/*@include other/x.js*/\n", src), /outside source/); checks++;
  for (const [text, rx] of [[".a { b:`1`; }\n", /not static CSS/], [".a { b:${1}; }\n", /not static CSS/], [".a { content:'\\2022'; }\n", /not static CSS/],
    [".a { b:1; }", /end with a newline/], ["/*@include core/d.js*/\n", /Nested include/]]) {
    put("styles/a.css", text); assert.throws(() => expandIncludes(card, src), rx); checks++;
  }
  put("styles/a.css", ".a { b:1; }\n");
  assert.throws(() => expandIncludes(card.replace("*/\nconst E", "*/ const E"), src), /Malformed include marker/); checks++;

  // Design helper scripts and the complete build, on a temporary copy of the build inputs and outputs.
  // postcss and tailwindcss resolve through NODE_PATH; the font and icon packages the helpers read by path are copied.
  const repo = path.resolve(__dirname, ".."), fx = path.join(tmp, "project");
  const copy = (rel) => fs.cpSync(path.join(repo, rel), path.join(fx, rel), {recursive: true, filter: (src) => !src.includes("__pycache__")});
  for (const rel of ["scripts", "source", "custom_components/deepal_companion", "tests/test_accent_contrast.cjs", "node_modules/@fontsource-variable/inter",
    "node_modules/@fontsource-variable/jetbrains-mono", "node_modules/@fortawesome/fontawesome-free/svgs", "node_modules/@fortawesome/fontawesome-free/LICENSE.txt"]) copy(rel);
  // Counts the file operations of every Node process the build starts (the build, its helpers, syntax and contrast checks).
  const log = path.join(tmp, "operations.log"), probe = path.join(tmp, "count-operations.cjs");
  fs.writeFileSync(probe, "const fs=require('fs'),c={writeFileSync:0,copyFileSync:0,unlinkSync:0};for(const k of Object.keys(c)){const o=fs[k];fs[k]=function(...a){c[k]++;return o.apply(this,a);};}process.on('exit',()=>fs.appendFileSync(" + JSON.stringify(log) + ",JSON.stringify(c)+'\\n'));\n");
  const env = {...process.env, NODE_PATH: path.join(repo, "node_modules")};
  const run = (script, counted = false) => {
    if (counted) fs.writeFileSync(log, "");
    cp.execFileSync(process.execPath, [script], {cwd: fx, stdio: "pipe", env: counted ? {...env, NODE_OPTIONS: "-r " + JSON.stringify(probe)} : env});
    if (counted) return fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)).reduce((t, c) => { for (const k in c) t[k] = (t[k] || 0) + c[k]; return t; }, {});
  };
  const out = {fonts: "custom_components/deepal_companion/frontend/notification-assets/fonts.css", design: "custom_components/deepal_companion/frontend/notification-design.js", cost: "custom_components/deepal_companion/frontend/cost-design.js"};
  const at = (rel) => path.join(fx, rel);
  run("scripts/build-notification-design.cjs"); run("scripts/build-cost-design.cjs");   // outputs now match this copy's inputs
  const good = Object.fromEntries(Object.entries(out).map(([k, rel]) => [k, fs.readFileSync(at(rel))]));
  for (const rel of Object.values(out)) stamps[rel] = age(at(rel));
  run("scripts/build-notification-design.cjs");
  ok(fs.statSync(at(out.fonts)).mtimeMs === stamps[out.fonts] && fs.statSync(at(out.design)).mtimeMs === stamps[out.design], "build-notification-design.cjs keeps unchanged outputs (fonts.css, notification-design.js) and their timestamps");
  run("scripts/build-cost-design.cjs");
  ok(fs.statSync(at(out.cost)).mtimeMs === stamps[out.cost], "build-cost-design.cjs keeps an unchanged cost-design.js and its timestamp");
  for (const rel of Object.values(out)) fs.unlinkSync(at(rel));
  run("scripts/build-notification-design.cjs"); run("scripts/build-cost-design.cjs");
  for (const [k, rel] of Object.entries(out)) ok(fs.readFileSync(at(rel)).equals(good[k]), rel + ": a missing helper output is generated again with the same bytes");
  fs.writeFileSync(at(out.cost), "x".repeat(good.cost.length));
  fs.writeFileSync(at(out.design), good.design.subarray(0, good.design.length >> 1));
  run("scripts/build-notification-design.cjs"); run("scripts/build-cost-design.cjs");
  ok(fs.readFileSync(at(out.cost)).equals(good.cost), "a same-size but different cost-design.js is rewritten");
  ok(fs.readFileSync(at(out.design)).equals(good.design), "a truncated notification-design.js is rewritten");
  for (const [rel, file] of [["source/cost-design.html", out.cost], ["source/notification-design.html", out.design]]) {
    const html = fs.readFileSync(at(rel), "utf8"), marker = "deepal-build-test-marker-" + path.basename(rel, ".html");
    assert.ok(/<body\b[^>]*>/i.test(html), rel + " has a body");
    fs.writeFileSync(at(rel), html.replace(/<body\b[^>]*>/i, (tag) => tag + "<span hidden>" + marker + "</span>"));
    run(rel.includes("cost") ? "scripts/build-cost-design.cjs" : "scripts/build-notification-design.cjs");
    ok(fs.readFileSync(at(file), "utf8").includes(marker), file + ": a changed design input reaches the output");
    stamps[file] = age(at(file));
    run(rel.includes("cost") ? "scripts/build-cost-design.cjs" : "scripts/build-notification-design.cjs");
    ok(fs.statSync(at(file)).mtimeMs === stamps[file], file + ": the next run with the same input does not rewrite it");
  }
  // Complete build: once to bring every output up to date, then again with nothing changed.
  run("scripts/build.cjs");
  const tree = () => ["custom_components", "source"].flatMap((d) => fs.readdirSync(at(d), {recursive: true}).map((p) => d + "/" + p.split(path.sep).join("/"))).filter((p) => fs.statSync(at(p)).isFile()).sort();
  const bytes = {};
  for (const p of tree()) { stamps[p] = age(at(p)); bytes[p] = fs.readFileSync(at(p)); }
  const ops = run("scripts/build.cjs", true);
  // Font and licence files are copied with fs.copyFileSync as before (unchanged behaviour); Windows keeps their date, Linux does not.
  const copied = (p) => p.includes("/notification-assets/fonts/") || p.endsWith("Font-Awesome-LICENSE.txt");
  eq(tree(), Object.keys(bytes), "a build with nothing changed creates and removes no file");
  eq(tree().filter((p) => !fs.readFileSync(at(p)).equals(bytes[p])), [], "a build with nothing changed changes no content");
  eq(tree().filter((p) => !copied(p) && fs.statSync(at(p)).mtimeMs !== stamps[p]), [], "a build with nothing changed keeps every generated file's timestamp");
  eq([ops.writeFileSync, ops.unlinkSync], [0, 0], "a build with nothing changed calls writeFileSync and unlinkSync 0 times (copyFileSync calls: " + ops.copyFileSync + ")");
  console.log("Complete build with nothing changed: writeFileSync 0, unlinkSync 0, copyFileSync " + ops.copyFileSync + " (font and licence copies, unchanged behaviour).");
} finally {
  fs.rmSync(tmp, {recursive: true, force: true});
}
console.log("PASS: build writes only changed files (" + checks + " checks): unchanged files keep their timestamps; changed, same-size, missing, empty and UTF-8 files; read and write errors are thrown; .js/.gz pass normalises CRLF, repairs missing, corrupt and stale .gz, removes only orphan .js.gz, and a repeated pass writes nothing; the design helper scripts keep unchanged outputs and repair missing, changed and truncated ones; a complete build with nothing changed writes no file.");
