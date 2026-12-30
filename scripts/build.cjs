const fs=require("fs"),vm=require("vm"),cp=require("child_process"),assert=require("assert"),z=require("zlib");
const root="custom_components/deepal_companion",front=root+"/frontend";
// Write a generated file only when its bytes differ, so unchanged outputs keep their timestamps. A missing file is created; any other read error is thrown.
const writes={written:0,unchanged:0};
function writeIfChanged(file,data){const next=Buffer.isBuffer(data)?data:Buffer.from(data,"utf8");let current=null;try{current=fs.readFileSync(file);}catch(error){if(error.code!=="ENOENT")throw error;}if(current&&current.equals(next)){writes.unchanged++;return false;}fs.writeFileSync(file,next);writes.written++;return true;}
// Home Assistant serves a .gz next to a .js when one exists, so every .js must have a matching, current .gz and no .gz may be left without its .js.
const walk=(dir)=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(dir+"/"+e.name):[dir+"/"+e.name]);
function finishFrontend(dir){
 const all=walk(dir);
 for(const f of all.filter(x=>x.endsWith(".js.gz")&&!fs.existsSync(x.slice(0,-3))))fs.unlinkSync(f);
 for(const f of all.filter(x=>x.endsWith(".js"))){const lf=fs.readFileSync(f,"utf8").replace(/\r\n/g,"\n");writeIfChanged(f,lf);writeIfChanged(f+".gz",z.gzipSync(Buffer.from(lf,"utf8")));}
 for(const f of walk(dir).filter(x=>x.endsWith(".js"))){
  if(!z.gunzipSync(fs.readFileSync(f+".gz")).equals(fs.readFileSync(f)))throw new Error("Compressed copy differs from "+f);
 }
}
// Card source fragments (source/styles/*.css, source/core/*.js, source/ui/*.js): source/card.js keeps a marker
// `/*@include <path under source/>*/` at the end of a line where each block stood. The build puts the file back verbatim
// at that place before any other step, so the assembled card text (DEFAULTS slice, name rewrites, generated outputs) is
// the same as with one file. Each fragment is included exactly once, never nested; a .css fragment is static CSS inside a
// template literal (no backtick, no ${, no backslash). Every file in those folders must be included (no orphans).
const INCLUDE_DIRS={"styles":".css","core":".js","ui":".js"};
function expandIncludes(src,base="source"){
 const seen=new Set();
 const out=src.replace(/\/\*@include ([\w./-]+)\*\/\r?\n/g,(m,rel)=>{
  const ext=INCLUDE_DIRS[rel.split("/")[0]];
  if(!ext||!rel.endsWith(ext)||rel.split("/").length!==2)throw new Error("Include outside source/styles|core|ui: "+rel);
  if(seen.has(rel))throw new Error("Fragment included twice: "+rel);seen.add(rel);
  const t=fs.readFileSync(base+"/"+rel,"utf8");
  if(!t.endsWith("\n"))throw new Error("Fragment must end with a newline: "+rel);
  if(t.includes("/*@include"))throw new Error("Nested include in "+rel);
  if(ext===".css"&&/[`\\]|\$\{/.test(t))throw new Error("CSS fragment is not static CSS (backtick, ${ or backslash): "+rel);
  return t;});
 if(out.includes("/*@include"))throw new Error("Malformed include marker in source/card.js");
 for(const dir of Object.keys(INCLUDE_DIRS)){let names=[];try{names=fs.readdirSync(base+"/"+dir);}catch(e){if(e.code!=="ENOENT")throw e;}
  for(const n of names)if(n.endsWith(INCLUDE_DIRS[dir])&&!seen.has(dir+"/"+n))throw new Error("Fragment not included by source/card.js: "+dir+"/"+n);}
 return out;
}
// tests/test_build_incremental.cjs and tests/test_card_components.cjs load these helpers without running the build.
if(require.main!==module){module.exports={writeIfChanged,finishFrontend,writes,expandIncludes};return;}
const version=JSON.parse(fs.readFileSync(root+"/manifest.json","utf8")).version;
// The one source of the revision is const.py. Whitespace and quote style around the value do not matter.
const revision=fs.readFileSync(root+"/const.py","utf8").match(/^FRONTEND_REVISION\s*=\s*["']([^"']+)["']/m)[1];
cp.execFileSync(process.execPath,["scripts/build-tokens.cjs"],{stdio:"inherit"});
cp.execFileSync(process.execPath,["scripts/build-cost-design.cjs"],{stdio:"inherit"});
// Required replacement anchors: fail the build when one is missing, or repeated where exactly one is required. first:true keeps String.replace first-match semantics.
function req(src,file,anchor,next,{first=false}={}){const count=typeof anchor==="string"?src.split(anchor).length-1:(src.match(new RegExp(anchor.source,"g"))||[]).length;if(!count)throw new Error("Build anchor missing in "+file+": "+String(anchor).slice(0,80));if(count>1&&!first)throw new Error("Build anchor occurs "+count+" times in "+file+" (exactly one required): "+String(anchor).slice(0,80));return src.replace(anchor,next);}
const original=expandIncludes(fs.readFileSync("source/card.js","utf8"));
const defaultsStart=original.indexOf("const SECTIONS ="),defaultsEnd=original.indexOf("// Keys changed from the settings UI");
const context={};vm.createContext(context);vm.runInContext(original.slice(defaultsStart,defaultsEnd)+";this.defaults=DEFAULTS",context);
writeIfChanged(root+"/setting_keys.json",JSON.stringify([...Object.keys(context.defaults),"companion_design","companion_width"],null,2));
writeIfChanged(root+"/defaults.json",JSON.stringify({...context.defaults,companion_design:"",companion_width:0},null,2));
let main=req(original,"source/card.js","const DEFAULTS = {",'const DEFAULTS = { companion_design: "", companion_width: 0,').replaceAll("deepal-s05-card","deepal-companion-card").replaceAll("deepal-s05-settings","deepal-companion-settings").replaceAll("__DEEPAL_S05_","__DEEPAL_COMPANION_");
// Transient display choices stay separate for independent cards, without changing their UI.
main=main.replaceAll("deepal-s05-view:"+"$"+"{this._c.prefix}","deepal-companion-view-choice:"+"$"+"{this._companion.view_id}");
main=main.replaceAll("deepal-s05-more:"+"$"+"{this._c.prefix}","deepal-companion-more:"+"$"+"{this._companion.view_id}");
main=main.replaceAll("deepal-s05-more:"+"$"+"{c.prefix}","deepal-companion-more:"+"$"+"{this._companion.view_id}");
main=req(main,"source/card.js",/const CARD_VERSION = "[^"]+";/,'const CARD_VERSION = '+JSON.stringify(version)+';');
const baseStart=main.indexOf("const SCRIPT_BASE ="),baseEnd=main.indexOf("})();",baseStart)+5;assert(baseStart>=0&&baseEnd>baseStart);
main=main.slice(0,baseStart)+'const SCRIPT_BASE = "/deepal_companion/frontend/";'+main.slice(baseEnd);
const bridge=fs.readFileSync("source/companion-bridge.js","utf8")+"\n"+fs.readFileSync("source/companion-editor-bridge.js","utf8")+"\n"+fs.readFileSync("source/companion-entities.js","utf8")+"\n"+fs.readFileSync("source/companion-ui.js","utf8")+"\n"+fs.readFileSync("source/companion-app-forms.js","utf8")+"\n"+fs.readFileSync("source/companion-design.js","utf8");
const hook="customElements.define(SETTINGS_TAG, DeepalS05Settings);";assert(main.includes(hook));main=main.replace(hook,fs.readFileSync("source/companion-settings.js","utf8")+"\n\n"+bridge+"\n"+fs.readFileSync("source/companion-security.js","utf8")+"\n"+fs.readFileSync("source/companion-stats.js","utf8")+"\n"+fs.readFileSync("source/companion-power.js","utf8")+"\n"+fs.readFileSync("source/companion-charging-controls.js","utf8")+"\n"+fs.readFileSync("source/companion-energy-tile.js","utf8")+"\n"+fs.readFileSync("source/companion-charge-prompt.js","utf8")+"\n"+fs.readFileSync("source/companion-refuel.js","utf8")+"\n"+fs.readFileSync("source/companion-charge-curve.js","utf8")+"\n"+fs.readFileSync("source/companion-charge-cost.js","utf8")+"\n"+fs.readFileSync("source/companion-notification-card.js","utf8")+"\n"+fs.readFileSync("source/companion-info-tiles.js","utf8")+"\n"+fs.readFileSync("source/companion-airflow.js","utf8")+"\n"+fs.readFileSync("source/companion-climate.js","utf8")+"\n"+fs.readFileSync("source/companion-climate-glow.js","utf8")+"\n"+fs.readFileSync("source/companion-vehicle-view.js","utf8")+"\n"+fs.readFileSync("source/companion-location.js","utf8")+"\n"+fs.readFileSync("source/companion-trips.js","utf8")+"\n"+fs.readFileSync("source/companion-departure.js","utf8")+"\n"+fs.readFileSync("source/companion-valet.js","utf8")+"\n"+fs.readFileSync("source/companion-xmas.js","utf8")+"\n"+fs.readFileSync("source/companion-tron.js","utf8")+"\n"+fs.readFileSync("source/companion-costumes.js","utf8")+"\n"+hook);

main=req(main,"source/card.js",'name: "Deepal S05 Control Panel"','name: "Deepal Companion"');
// The card and energy bundles are written once, by the loop below, after their version and revision references are added, with the LF line endings finishFrontend() would give them.
const built={"companion-card.js":main.replace(/\r\n/g,"\n")};
let energy=fs.readFileSync("source/energy.js","utf8").replaceAll("__DEEPAL_S05_","__DEEPAL_COMPANION_");
const modelHook="      const m = model(raw, tEnd, cap, t0, nDS, cur, K.haFmt(hass).timeZone);";assert(energy.includes(modelHook));
energy=req(energy,"source/energy.js",modelHook,modelHook+"\n"+fs.readFileSync("source/companion-energy-hook.js","utf8"));
energy=req(energy,"source/energy.js",'this.cacheKey=this.key+"_"+(card._hass?.user?.id||"local");','this.cacheKey=this.key+"_"+(card._hass?.user?.id||"local")+"_"+(card._companion?.vehicle_id||"");');
// ChargingCosts.history in source/energy.js reads the backend sessions (pricing and Per day totals) and handles a failed read; result(g) shows only that backend pricing, no browser fallback.
energy=req(energy,"source/energy.js",'const LOAD = () => K.loaderHtml("bolt");','EN.ChargingCosts = ChargingCosts;\nEN.styles = (window.__DEEPAL_COMPANION_UI?.controlsCss || "") + PCSS;\nconst LOAD = () => K.loaderHtml("bolt");');
energy=req(energy,"source/energy.js",'  let off = 0, period = 7, reqId = 0, limitT = null;','  let off = 0, period = 7, reqId = 0, limitT = null;\n  let costView=false,lastEnergyModel=null;');
energy=req(energy,"source/energy.js",'EN.panel = (d, card, options = {}) => {',fs.readFileSync("source/charging-history.js","utf8")+"\n"+fs.readFileSync("source/charging-chart.js","utf8")+"\n"+fs.readFileSync("source/charging-cost-view.js","utf8")+"\n"+fs.readFileSync("source/energy-today.js","utf8")+'\nEN.panel = (d, card, options = {}) => {');
energy=req(energy,"source/energy.js",'      const t0 = wkStart(off,real), tEnd =',fs.readFileSync("source/charging-cost-run.js","utf8")+'\n      const t0 = wkStart(off,real), tEnd =');
energy=req(energy,"source/energy.js",'  d.addEventListener("click", (e) => {',fs.readFileSync("source/charging-cost-tabs.js","utf8")+'\n  d.addEventListener("click", (e) => {');
energy=req(energy,"source/energy.js",'      body().innerHTML = view(m, ctx);','      lastEnergyModel=m;\n      body().innerHTML = view(m, ctx);',{first:true});
energy=req(energy,"source/energy.js",'const refresh = () => { if (customActive() ? custom.end > Date.now() : off === 0) run(false); };','const refresh = () => { if (customActive() ? custom.end > Date.now() : (todayView || costView || off === 0)) run(false); };');
// Identity replacement kept as-is (no effect on output); intentionally optional.
energy=energy.replace('if(g.pricing&&JSON.stringify(g.assignment||null)===JSON.stringify(r||null))','if(g.pricing&&JSON.stringify(g.assignment||null)===JSON.stringify(r||null))');
// The browser no longer reads charger sensors to price charges (the backend prices them), so there is no sensor read to skip.
built["energy/energy.js"]=energy.replace(/\r\n/g,"\n");
for(const file of ["charging-curve.js","precondition-controls.js","companion-precondition.js","companion-card.js","energy/energy.js","notification-rules.js","companion-panel.js","companion-dashboard.js","companion-health.js","companion-charger.js","companion-car-log.js","companion-maintenance.js","companion-live.js","companion-card-panel.js","profile-field.js","notification-activity.js","cost-design.js","companion-cost-design.js","loader.js","companion-control-center.js","companion-alert-center.js","notification-model.js",...fs.readdirSync(front+"/lang").filter(x=>x.endsWith(".js")).map(x=>"lang/"+x)]){
 if(file.startsWith("lang/"))writeIfChanged(front+"/"+file,fs.readFileSync(front+"/"+file,"utf8").replaceAll("__DEEPAL_S05_","__DEEPAL_COMPANION_"));
 writeIfChanged(front+"/"+file,(built[file]??fs.readFileSync(front+"/"+file,"utf8")).replace(/\?v=\d+\.\d+\.\d+(?:-[\w.]+)?(?:&rev=[\w.-]+)?/g,'?v='+version+'&rev='+revision).replace(/\?v=\$\{CARD_VERSION\}(?:&rev=[\w.-]+)?/g,'?v=${CARD_VERSION}&rev='+revision));
 cp.execFileSync(process.execPath,["--check",front+"/"+file]);
 writeIfChanged(front+"/"+file+".gz",z.gzipSync(fs.readFileSync(front+"/"+file)));
}
finishFrontend(front);
console.log("Generated files: "+writes.written+" written, "+writes.unchanged+" unchanged.");
console.log("Companion bundles built; all JavaScript syntax checks passed; every .gz matches its .js.");
require("child_process").execFileSync(process.execPath,["tests/test_accent_contrast.cjs"],{stdio:"inherit"});
