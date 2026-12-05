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
page.on("pageerror",e=>console.log("C: PE",e.message));page.on("console",m=>console.log("C:",m.text()));
 await page.goto("http://127.0.0.1:"+server.address().port);
 const res=await page.evaluate(async()=>{
  const mod=await import("/deepal_companion/frontend/companion-maintenance.js");
  const item=(id,name,cat,o={})=>({id,name,category:cat,kinds:["inspection"],note:"",time_only:false,enabled:true,interval_months:12,interval_km:20000,source:"total",factory_months:12,factory_km:20000,factory_source:"total",custom:false,base:{date:"2026-06-20",km:5000,origin:"item"},notify:{enabled:true,soon:true,due:true,overdue:true,complete:false,days:30,km:1000},notify_own:{},due_date:"2027-06-20",due_km:25000,remaining_days:200,remaining_km:11550,progress:.3,mileage_unavailable:false,status:"ok",...o});
  let data={enabled:true,vehicle:{name:"Deepal S05",powertrain:"phev"},today:"2027-01-01",mileage:13450,awd:false,config:{awd:false,driving:"normal",initial:{mode:"new",date:"2026-06-20",km:5000,completed:[]},notify:{days:30,km:1000,soon:true,due:true,overdue:true,complete:false,devices:[]}},
   summary:{status:"ok",name:"General service",due_date:"2027-06-20",due_km:25000,remaining_days:200,remaining_km:11550,counts:{}},counts:{due_soon:0,overdue:1},categories:[{id:"general",name:"General service"},{id:"climate",name:"Air conditioning"}],currency:"EUR",severe_available:true,item_names:{general_service:"General service",tyres:"Tyres",cabin_filter:"Cabin air filter"},
   items:[item("general_service","General service","general"),item("cabin_filter","Cabin air filter","climate",{time_only:true,interval_km:null,factory_km:null,remaining_km:null,status:"overdue",remaining_days:-3})],
   next_items:[{id:"general_service",name:"General service",kinds:["service"],status:"ok",due_date:"2027-06-20",due_km:25000,lead:true,visit:"annual"},{id:"tyres",name:"Tyres",kinds:["inspection","adjustment"],status:"due_soon",due_date:"2027-06-20",due_km:25000,lead:false,visit:"annual"}],history:[{id:"h1",date:"2026-06-20",km:5000,fuel_km:null,items:[{id:"general_service",action:"serviced"}],workshop:"W",cost:120,currency:"EUR",notes:""}],history_total:1,history_offset:0,devices:[{svc:"notify.p",name:"Phone"}]};
  const calls=[];const stage=document.createElement("div");document.body.append(stage);
  let sub=null;const panel={t:(s,...a)=>s.replace(/\{(\d+)\}/g,(m,i)=>a[i]),selected:{vehicle_id:"car"},_hass:{user:{is_admin:true},locale:{language:"en"},connection:{subscribeMessage:async cb=>{sub=cb;return()=>{};}}},config:{},shadowRoot:null,confirmDialog:async()=>true,
   request:async(op,d)=>{calls.push([op,d]);
    if(op==="maintenance_get"&&window.mtMileage!=null)data={...data,mileage:window.mtMileage};
    if(op==="maintenance_get"&&window.mtDisabled)data={...data,enabled:false,next_items:[]};
    if(op==="maintenance_record_save"){data={...data,history:[{id:"h2",date:d.date,km:d.km,items:d.items,workshop:"",cost:null,notes:""}],history_total:1};}return data;}};
  const page=await mod.mountMaintenance(panel,stage);
  const q=s=>stage.querySelector(s),sleep=ms=>new Promise(r=>setTimeout(r,ms));await sleep(100);
  const out={};
  out.sections=[...stage.querySelectorAll("section[data-sec]")].map(d=>d.dataset.sec);
  out.noCollapse=stage.querySelectorAll("details,summary").length===stage.querySelectorAll("[data-sec=todo] details,[data-sec=todo] summary").length;out.groups=stage.querySelectorAll("[data-sec=todo] details.vgroup").length;out.collapsed=![...stage.querySelectorAll("[data-sec=todo] details.vgroup")].some(d=>d.open);out.inGroup=stage.querySelectorAll("[data-sec=todo] details[data-visit=annual] .lrow").length;
  out.jump=stage.querySelectorAll("[data-jump]").length===5;out.todoRows=stage.querySelectorAll('[data-sec=todo] .lrow').length;
  out.noFuel=!/[Ff]uel/.test(stage.textContent);
  out.noNotifyOnPage=!/otification/.test(stage.textContent)&&!stage.querySelector('[data-act="notify-edit"],[data-act="notify-save"]');
  q('[data-item="cabin_filter"]').click();await sleep(100);
  let sh=document.querySelector("dialog.mt-dialog");
  out.noNotifyInSheet=!!sh&&!/otification|Days before|Kilometres before/.test(sh.textContent)&&!sh.querySelector('[data-f^="n_"]');
  out.timeOnlyNoMileage=!!sh&&!sh.querySelector('[data-f="km"]')&&!sh.querySelector('[data-f="base_km"]')&&!!sh.querySelector('[data-f="months"]');
  sh.querySelector("h2").textContent==="Cabin air filter"&&(out.sheetTitle=true);
  out.closeButton=!!sh.querySelector('[data-close]');sh.querySelector('[data-close]').click();await sleep(50);out.closedByButton=!document.querySelector("dialog.mt-dialog");
  q('[data-item="general_service"]').click();await sleep(100);sh=document.querySelector("dialog.mt-dialog");
  out.general=!!sh.querySelector('[data-f="km"]');sh.dispatchEvent(new Event("cancel",{cancelable:true}));await sleep(50);
  out.sheetsClosed=!document.querySelector("dialog.mt-dialog");
  q('[data-act="record"]').click();await sleep(300);
  const dlg=document.querySelector("dialog.mt-dialog")||stage.querySelector("dialog.mt-dialog");out.dialog=!!dlg;
  out.prefillDate=dlg&&dlg.querySelector("[name=date]").value==="2027-01-01";out.prefillKm=dlg&&dlg.querySelector("[name=km]").value==="13450";
  dlg.querySelector('[data-it="general_service"]').checked=true;dlg.querySelector("[data-ok]").click();await sleep(200);
  const save=calls.find(c=>c[0]==="maintenance_record_save");out.saved=!!save&&save[1].items[0].id==="general_service"&&save[1].km===13450;
  out.closed=!document.querySelector("dialog.mt-dialog");
  out.noOtherWrites=calls.filter(c=>c[0]!=="maintenance_get"&&c[0]!=="maintenance_record_save").length===0;
  /* MF-01: a refresh with the same payload writes nothing; one with new data keeps the groups open */
  const overviewSection=q('[data-sec=overview]');
  sub({vehicle_id:"car"});await sleep(400);
  out.unchangedKeepsDom=q('[data-sec=overview]')===overviewSection;
  q('[data-sec=todo] details[data-visit=annual] summary').click();await sleep(50);
  out.openedGroup=q('[data-sec=todo] details[data-visit=annual]').open===true;
  window.mtMileage=13460;sub({vehicle_id:"car"});await sleep(500);
  out.groupKeptAfterRefresh=!!q('[data-sec=todo] details[data-visit=annual]')?.open&&q('[data-sec=overview]').textContent.includes("13,460");
  window.mtMileage=null;
  /* MF-04: singular and plural item counts, not a concatenated word */
  out.itemCounts=/2 items/.test(q('[data-sec=todo]').textContent)&&/1 item/.test(q('[data-sec=history]').textContent);
  /* MF-02: switched off is not "setup required" */
  window.mtDisabled=true;sub({vehicle_id:"car"});await sleep(500);
  out.disabled=!q('[data-sec=todo]')?.textContent.includes("Maintenance is disabled")?false:!/Setup required/.test(q('[data-sec=todo]').textContent);
  page.destroy();return out;});
 let fails=0;const ok=(n,c)=>{console.log(c?"ok  ":"FAIL",n);if(!c)fails++;};
 ok("one page with overview, set-up, schedule and history sections",JSON.stringify(res.sections)==='["overview","todo","setup","schedule","history"]');
 ok("plain list: no collapsible sections or chevrons, four jump chips",res.noCollapse&&res.jump&&res.groups===1&&res.collapsed&&res.inGroup===2&&res.closeButton);
 ok("item row opens its sheet; time-only item shows no mileage fields",res.timeOnlyNoMileage&&res.general&&res.sheetTitle&&res.sheetsClosed&&res.closedByButton);
 ok("no fuel mileage anywhere",res.noFuel);
 ok("no notification controls on the page or in an item sheet (reminders live on the Notifications page)",res.noNotifyOnPage&&res.noNotifyInSheet);
 ok("Record Service dialog opens prefilled with today and current mileage",res.dialog&&res.prefillDate&&res.prefillKm);
 ok("saving sends only the chosen items and closes",res.saved&&res.closed&&res.noOtherWrites);
 ok("a refresh keeps an open group and an unchanged payload rewrites nothing",res.unchangedKeepsDom&&res.openedGroup&&res.groupKeptAfterRefresh);
 ok("item counts are singular and plural",res.itemCounts);
 ok("switched off shows the disabled state, not setup required",res.disabled);
 await b.close();server.close();process.exit(fails?1:0);})();
