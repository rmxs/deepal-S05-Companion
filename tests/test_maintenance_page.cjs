const fs=require("fs"),path=require("path"),http=require("http");
const repo=path.resolve(__dirname,".."),outDir=process.argv[2]||null;
const {chromium}=require(path.join(repo,"node_modules/playwright-core"));
const base=path.join(repo,"custom_components/deepal_companion/frontend");
const mime={".js":"text/javascript; charset=utf-8",".css":"text/css",".svg":"image/svg+xml",".webp":"image/webp",".jpg":"image/jpeg",".png":"image/png"};
const server=http.createServer((q,r)=>{const u=new URL(q.url,"http://x");const rel=u.pathname.startsWith("/deepal_companion/frontend/")?u.pathname.slice(27):null;
 if(rel!==null){const f=path.resolve(base,rel);if(f.startsWith(base)&&fs.existsSync(f)){r.setHeader("Content-Type",mime[path.extname(f)]||"application/octet-stream");r.end(fs.readFileSync(f));return}r.writeHead(404);r.end();return}
 r.setHeader("Content-Type","text/html");r.end('<html><body style="margin:0;background:#17191c;color:#eee;font:14px Arial;--card-background-color:#232528;--primary-background-color:#17191c;--primary-text-color:#eee;--secondary-text-color:#aaa;--divider-color:#42464a;--primary-color:#29c99a"><div id="w" style="padding:16px;box-sizing:border-box"></div></body></html>')});

(async()=>{await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const b=await chromium.launch({headless:true});const page=await b.newPage({viewport:{width:422,height:1000}});const errs=[];page.on("pageerror",e=>errs.push(e.message));
 await page.goto("http://127.0.0.1:"+server.address().port);
 const res=await page.evaluate(async()=>{
  await import("/deepal_companion/frontend/companion-card.js"); /* the panel always has the card bundle: it owns the shared Service Timeline */
  const mod=await import("/deepal_companion/frontend/companion-maintenance.js");
  const item=(id,name,cat,o={})=>({id,name,category:cat,kinds:["inspection"],note:"",time_only:false,enabled:true,interval_months:12,interval_km:20000,source:"total",factory_months:12,factory_km:20000,factory_source:"total",custom:false,base:{date:"2026-06-20",km:5000,origin:"item"},notify:{enabled:true,soon:true,due:true,overdue:true,complete:false,days:30,km:1000},notify_own:{},due_date:"2027-06-20",due_km:25000,remaining_days:200,remaining_km:11550,progress:.3,mileage_unavailable:false,status:"ok",...o});
  let data={enabled:true,vehicle:{name:"Deepal S05",powertrain:"phev"},today:"2027-01-01",mileage:13450,awd:false,config:{awd:false,driving:"normal",initial:{mode:"new",date:"2026-06-20",km:5000,completed:[]},notify:{enabled:true,days:[30],km:[1000],due:true,overdue:true,complete:false,devices:[]}},
   summary:{status:"ok",item:"general_service",name:"General service",due_date:"2027-06-20",due_km:25000,remaining_days:200,remaining_km:11550,counts:{}},counts:{due_soon:0,overdue:1},categories:[{id:"general",name:"General service"},{id:"climate",name:"Air conditioning"}],currency:"EUR",severe_available:true,item_names:{general_service:"General service",tyres:"Tyres",cabin_filter:"Cabin air filter"},
   items:[item("general_service","General service","general",{kinds:["recommended_replacement"]}),item("cabin_filter","Cabin air filter","climate",{time_only:true,interval_km:null,factory_km:null,remaining_km:null,status:"overdue",remaining_days:-3})],
   groups:[{key:"|time-bad",due_date:"2026-12-29",due_km:null,time_only:true,status:"overdue",remaining_days:-3,remaining_km:null,mileage_unavailable:false,items:["cabin_filter"]},{key:"2027-06-20|25000|both",due_date:"2027-06-20",due_km:25000,time_only:false,status:"ok",remaining_days:200,remaining_km:11550,mileage_unavailable:false,items:["general_service"]}],
   next_items:[{id:"general_service",name:"General service",kinds:["service"],status:"ok",due_date:"2027-06-20",due_km:25000,lead:true,visit:"annual"},{id:"tyres",name:"Tyres",kinds:["inspection","adjustment"],status:"due_soon",due_date:"2027-06-20",due_km:25000,lead:false,visit:"annual"}],history:[{id:"h1",date:"2026-06-20",km:5000,fuel_km:null,items:[{id:"general_service",action:"serviced"}],workshop:"W",cost:120,currency:"EUR",notes:""}],history_total:1,history_offset:0,devices:[{svc:"notify.p",name:"Phone"}]};
  const calls=[];const stage=document.createElement("div");document.body.append(stage);
  let sub=null;const panel={t:(s,...a)=>s.replace(/\{(\d+)\}/g,(m,i)=>a[i]),selected:{vehicle_id:"car"},_hass:{user:{is_admin:true},locale:{language:"en"},connection:{subscribeMessage:async cb=>{sub=cb;return()=>{};}}},config:{},shadowRoot:null,confirmDialog:async()=>true,navigateMode:m=>{window.navigated=m;},
   request:async(op,d)=>{calls.push([op,d]);
    if(op==="maintenance_get"&&window.mtMileage!=null)data={...data,mileage:window.mtMileage};
    if(op==="maintenance_get"&&window.mtDisabled)data={...data,enabled:false,next_items:[],groups:[]};
    if(op==="maintenance_record_save"&&window.mtFail)throw new Error("Home Assistant is offline");
    if(op==="maintenance_record_save"){data={...data,history:[{id:"h2",date:d.date,km:d.km,items:d.items,workshop:"",cost:null,notes:""}],history_total:1};}return data;}};
  const page=await mod.mountMaintenance(panel,stage);
  const q=s=>stage.querySelector(s),sleep=ms=>new Promise(r=>setTimeout(r,ms));await sleep(100);
  const out={};const writes=()=>calls.filter(c=>c[0]!=="maintenance_get");
  /* destinations are tabs in one workspace, with Record Service as the primary action */
  out.tabs=[...stage.querySelectorAll("[data-tab][role=tab]")].map(b=>b.dataset.tab);
  out.overviewSelected=q('[role=tab][data-tab=overview]').getAttribute("aria-selected")==="true";
  out.recordButton=!!q('[data-act="record"]');
  out.hero=!!q("[data-hero]")&&!!q('[data-meter=time]')&&!!q('[data-meter=distance]');
  const groupState=()=>[...stage.querySelectorAll("[data-timeline] details[data-mg]")].map(g=>[g.querySelector("summary b").textContent,g.open,[...g.querySelectorAll("[data-item]")].map(i=>i.dataset.item).join()]);
  out.groups=groupState();out.noTicks=!stage.querySelector('[data-timeline] [icon*="check"]');
  /* each ring shows its own deadline: the days and the kilometres left, with the full sentence for a screen reader */
  const ring=m=>q('[data-meter='+m+'] .dk-ring');out.rings=[ring('time'),ring('distance')].map(r=>[r.querySelector('[data-dk-val]').textContent,r.getAttribute('aria-label')]);
  out.noFuel=!/[Ff]uel/.test(stage.textContent);
  out.noNotifyOnPage=!/otification/.test(stage.textContent)&&!stage.querySelector('[data-act="notify-edit"],[data-act="notify-save"]');
  out.noDialogs=!document.querySelector("dialog")&&!stage.querySelector("dialog");
  /* a time-only item opens its focused editor without mileage fields */
  q('[data-tab=schedule]').click();await sleep(50);
  out.row=q('[data-items] [data-item="general_service"]').textContent;
  out.scheduleGroups=[...stage.querySelectorAll("[data-items] .grp")].map(g=>g.dataset.cat);
  q('[data-item="cabin_filter"]').click();await sleep(100);
  let ed=q('.ed[data-editor=item]');
  out.timeOnlyNoMileage=!!ed&&!ed.querySelector('[data-f="km"]')&&!ed.querySelector('[data-f="base_km"]')&&!!ed.querySelector('[data-f="months"]');
  out.itemTitle=ed&&ed.querySelector("h2").textContent==="Cabin air filter";
  out.noNotifyInEditor=!!ed&&!/otification|Days before|Kilometres before/.test(ed.textContent);
  q('[data-act=ed-cancel]').click();await sleep(50);out.itemClosed=!q('.ed')&&!!q('[data-items]');
  q('[data-tab=overview]').click();await sleep(50);
  const second=stage.querySelectorAll("details[data-mg]")[1];second.querySelector("summary").click();await sleep(30);
  q('[data-timeline] [data-item="general_service"]').click();await sleep(100);
  out.general=!!q('.ed [data-f="km"]');
  stage.querySelector('.ed').dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));await sleep(50);
  out.escapeClosed=!q('.ed');out.groupsKept=groupState().map(g=>g[1]);
  /* Record Service: prefilled, Cancel writes nothing, a failed save keeps the draft, a good save sends only the chosen items */
  q('[data-act="record"]').click();await sleep(200);
  ed=q('.ed[data-editor=record]');out.recordEditor=!!ed;
  out.prefillDate=ed&&ed.querySelector("[name=date]").value==="2027-01-01";out.prefillKm=ed&&ed.querySelector("[name=km]").value==="13450";
  ed.querySelector("[name=workshop]").value="Draft";ed.querySelector("[name=workshop]").dispatchEvent(new Event("input",{bubbles:true}));
  q('[data-act=ed-cancel]').click();await sleep(50);
  out.cancelNoWrite=!q('.ed')&&writes().length===0;
  q('[data-act="record"]').click();await sleep(100);
  out.reopenedClean=q('[name=workshop]').value==="";
  q('[data-act=ed-save]').click();await sleep(50);
  out.needsItem=!!q('[data-err]').textContent&&writes().length===0;
  const box=q('[data-it="general_service"]');box.checked=true;box.dispatchEvent(new Event("change",{bubbles:true}));await sleep(30);
  q('[name=workshop]').value="Garage";
  window.mtFail=true;q('[data-act=ed-save]').click();await sleep(150);window.mtFail=false;
  out.failKeeps=!!q('.ed[data-editor=record]')&&/offline/.test(q('[data-err]').textContent)&&q('[name=workshop]').value==="Garage"&&q('[data-it="general_service"]').checked;
  calls.length=0;q('[data-act=ed-save]').click();q('[data-act=ed-save]').click();await sleep(200);
  out.oneSubmission=calls.filter(c=>c[0]==="maintenance_record_save").length===1;
  const save=calls.find(c=>c[0]==="maintenance_record_save");
  out.saved=!!save&&save[1].items.length===1&&save[1].items[0].id==="general_service"&&save[1].km===13450&&save[1].date==="2027-01-01"&&save[1].workshop==="Garage";
  out.closed=!q('.ed')&&/Service recorded/.test(stage.textContent);
  out.noOtherWrites=writes().filter(c=>c[0]!=="maintenance_record_save").length===0;
  out.refreshedValues=q('[data-recent]').textContent.includes("1 item")&&!q('[data-recent]').textContent.includes("—");
  /* a refresh with the same payload rewrites nothing; one with new data keeps an open record */
  const hero=q('[data-hero]');sub({vehicle_id:"car"});await sleep(400);
  out.unchangedKeepsDom=q('[data-hero]')===hero;
  window.mtMileage=13460;sub({vehicle_id:"car"});await sleep(500);
  out.mileageRefreshed=q('[data-mileage]').textContent.includes("13,460");out.groupsAfterRefresh=groupState().map(g=>g[1]);
  q('[data-tab=history]').click();await sleep(50);
  q('details.rec summary').click();await sleep(50);
  out.openedGroup=q('details.rec').open===true;
  window.mtMileage=13465;sub({vehicle_id:"car"});await sleep(500);
  out.groupKeptAfterRefresh=!!q('details.rec')?.open;
  q('[data-tab=overview]').click();await sleep(50);
  window.mtMileage=null;
  /* a refresh never replaces an open editor */
  q('[data-act="record"]').click();await sleep(100);q('[name=notes]').value="typing";
  window.mtMileage=13470;sub({vehicle_id:"car"});await sleep(500);
  out.editorSurvivesRefresh=q('[name=notes]')?.value==="typing";q('[data-act=ed-back]').click();await sleep(50);window.mtMileage=null;
  /* singular and plural item counts */
  out.itemCounts=/1 item(?!s)/.test(q('[data-timeline]').textContent)&&/1 item(?!s)/.test(q('[data-recent]').textContent);
  /* history lists records with edit and delete */
  q('[data-tab=history]').click();await sleep(50);
  out.history=stage.querySelectorAll('details.rec[data-rec]').length===1&&!!q('[data-act=hist-edit]')&&!!q('[data-act=hist-delete]');
  /* the recorded service reopens in the same editor, prefilled; Escape leaves it without a write; saving sends its id */
  calls.length=0;q('[data-act=hist-edit]').click();await sleep(80);
  out.reopenPrefill=!!q('.ed[data-editor=record]')&&q('[name=date]').value==="2027-01-01"&&q('[data-it="general_service"]').checked&&!q('[data-it="cabin_filter"]').checked;
  q('[name=notes]').value="Edited";q('[name=notes]').dispatchEvent(new Event("input",{bubbles:true}));
  stage.querySelector('.ed').dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,composed:true}));await sleep(60);
  out.escapeNoWrite=!q('.ed')&&writes().length===0;
  q('[data-act=hist-edit]').click();await sleep(80);q('[name=notes]').value="Edited";q('[name=notes]').dispatchEvent(new Event("input",{bubbles:true}));
  q('[data-act=ed-save]').click();await sleep(200);
  const upd=calls.find(c=>c[0]==="maintenance_record_save");
  out.reopenSaved=!!upd&&upd[1].id==="h2"&&upd[1].notes==="Edited"&&upd[1].items.length===1&&/Service record updated/.test(stage.textContent)&&q('[role=tab][data-tab=history]').getAttribute("aria-selected")==="true";
  /* Setup holds the master switch and links reminders to the alert settings */
  q('[data-tab=setup]').click();await sleep(50);
  out.setup=!!q('[data-act=master]')&&!!q('[data-baseline]')&&!q('[data-act="record"]')&&q('[data-act=master]').checked===true;
  /* a chosen vehicle history is a draft: a refresh keeps it, a refused save keeps it, leaving the tab drops it */
  const pick=q('[data-s=mode]');pick.value='serviced';pick.dispatchEvent(new Event('change',{bubbles:true}));await sleep(50);
  window.mtMileage=13480;sub({vehicle_id:"car"});await sleep(500);window.mtMileage=null;
  out.draftKept=q('[data-s=mode]').value==='serviced'&&stage.querySelectorAll('[data-done]').length>0;
  q('[data-tab=overview]').click();await sleep(30);q('[data-tab=setup]').click();await sleep(50);out.draftDropped=q('[data-s=mode]').value==='new';
  q('[data-act=alerts]').click();out.alertsLink=window.navigated==="notifications";
  /* switched off is not "setup required" */
  q('[data-tab=overview]').click();
  window.mtDisabled=true;sub({vehicle_id:"car"});await sleep(500);
  out.disabled=/Maintenance is disabled/.test(stage.textContent)&&!/Setup required/.test(stage.textContent)&&!q('[data-act="record"]');
  page.destroy();return out;});
 if(process.env.DEBUG)console.log(JSON.stringify(res,null,1));
 let fails=0;const ok=(n,c)=>{console.log(c?"ok  ":"FAIL",n);if(!c)fails++;};
 ok("one workspace with Overview, Schedule, History and Setup tabs and a Record Service action",JSON.stringify(res.tabs)==='["overview","schedule","history","setup"]'&&res.overviewSelected&&res.recordButton&&res.hero);
 ok("the service groups come from the backend and all start closed, a time-only one is named after its item, no check marks; the schedule groups items by category",JSON.stringify(res.groups)==='[["Cabin air filter",false,"cabin_filter"],["25,000 km service",false,"general_service"]]'&&res.noTicks&&JSON.stringify(res.scheduleGroups)==='["general","climate"]');
 ok("a schedule row says it short and keeps each number beside its unit "+JSON.stringify(res.row),/Recommended change · 12\u00a0months · 20,000\u00a0km/.test(res.row));
 ok("the two rings show the days and the kilometres left of their own deadline",JSON.stringify(res.rings)==='[["200","200 days remaining, June 20, 2027"],["11,550","11,550 km remaining, at 25,000 km"]]');
 ok("a chosen vehicle history survives a refresh and is dropped when the tab is left",res.draftKept&&res.draftDropped);
 ok("no native dialogs: editors open inside the workspace",res.noDialogs&&res.recordEditor);
 ok("item row opens its editor; time-only item shows no mileage fields",res.timeOnlyNoMileage&&res.itemTitle&&res.itemClosed&&res.general&&res.escapeClosed);
 ok("what the reader opened stays open through an editor and a data update",JSON.stringify(res.groupsKept)==="[false,true]"&&JSON.stringify(res.groupsAfterRefresh)==="[false,true]");
 ok("no fuel mileage anywhere",res.noFuel);
 ok("no notification controls on the page or in an item editor",res.noNotifyOnPage&&res.noNotifyInEditor);
 ok("Record Service opens prefilled with today and current mileage",res.prefillDate&&res.prefillKm);
 ok("Cancel writes nothing and a reopened editor starts clean",res.cancelNoWrite&&res.reopenedClean);
 ok("saving without an item is refused before any write",res.needsItem);
 ok("a failed save keeps the editor, the draft and the error",res.failKeeps);
 ok("saving sends only the chosen items, closes and shows refreshed values",res.saved&&res.closed&&res.noOtherWrites&&res.refreshedValues);
 ok("a refresh keeps an open record and an unchanged payload rewrites nothing",res.unchangedKeepsDom&&res.mileageRefreshed&&res.openedGroup&&res.groupKeptAfterRefresh);
 ok("a refresh never replaces an open editor",res.editorSurvivesRefresh);
 ok("item counts are singular and plural",res.itemCounts);
 ok("history records offer edit and delete",res.history);
 ok("a double press of Save submits once",res.oneSubmission);
 ok("a recorded service reopens prefilled, Escape writes nothing, saving updates that record and returns to History",res.reopenPrefill&&res.escapeNoWrite&&res.reopenSaved);
 ok("setup holds the master switch and links reminders to alerts",res.setup&&res.alertsLink);
 ok("switched off shows the disabled state, not setup required",res.disabled);
 if(errs.length){console.log("page errors:",errs);fails++;}
 await b.close();server.close();process.exit(fails?1:0);})();
