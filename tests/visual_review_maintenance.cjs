const fs=require("fs"),path=require("path"),http=require("http");
const repo=path.resolve(__dirname,"..");
const {chromium}=require(path.join(repo,"node_modules/playwright-core"));
const base=path.join(repo,"custom_components/deepal_companion/frontend");
const mime={".js":"text/javascript; charset=utf-8",".css":"text/css",".svg":"image/svg+xml",".webp":"image/webp",".jpg":"image/jpeg",".png":"image/png"};
const server=http.createServer((q,r)=>{const u=new URL(q.url,"http://x");const rel=u.pathname.startsWith("/deepal_companion/frontend/")?u.pathname.slice(27):null;
 if(rel!==null){const f=path.resolve(base,rel);if(f.startsWith(base)&&fs.existsSync(f)){r.setHeader("Content-Type",mime[path.extname(f)]||"application/octet-stream");r.end(fs.readFileSync(f));return}r.writeHead(404);r.end();return}
 r.setHeader("Content-Type","text/html");r.end('<html><body style="margin:0;background:#17191c;color:#eee;font:14px Arial;--card-background-color:#232528;--primary-background-color:#17191c;--primary-text-color:#eee;--secondary-text-color:#aaa;--divider-color:#42464a;--primary-color:#29c99a"><div id="w" style="padding:16px;box-sizing:border-box"></div></body></html>')});
(async()=>{await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const width=Number(process.argv[2]||390),height=900;
 const b=await chromium.launch({headless:true});const page=await b.newPage({viewport:{width,height}});const errs=[];page.on("pageerror",e=>errs.push(e.message));
 await page.goto("http://127.0.0.1:"+server.address().port);
 const res=await page.evaluate(async()=>{ /* same setup as test_maintenance_page */
  const mod=await import("/deepal_companion/frontend/companion-maintenance.js");
  const item=(id,name,cat,o={})=>({id,name,category:cat,kinds:["inspection"],note:"",time_only:false,enabled:true,interval_months:12,interval_km:20000,source:"total",factory_months:12,factory_km:20000,factory_source:"total",custom:false,base:{date:"2026-06-20",km:5000,origin:"item"},notify:{enabled:true,soon:true,due:true,overdue:true,complete:false,days:30,km:1000},notify_own:{},due_date:"2027-06-20",due_km:25000,remaining_days:200,remaining_km:11550,progress:.3,mileage_unavailable:false,status:"ok",...o});
  let data={enabled:true,vehicle:{name:"Deepal S05",powertrain:"phev"},today:"2027-01-01",mileage:13450,awd:false,config:{awd:false,driving:"normal",initial:{mode:"new",date:"2026-06-20",km:5000,completed:[]},notify:{days:30,km:1000,soon:true,due:true,overdue:true,complete:false,devices:[]}},summary:{status:"ok",name:"General service",due_date:"2027-06-20",due_km:25000,remaining_days:200,remaining_km:11550,counts:{}},counts:{due_soon:0,overdue:1},categories:[{id:"general",name:"General service"},{id:"climate",name:"Air conditioning"}],currency:"EUR",severe_available:true,item_names:{general_service:"General service",tyres:"Tyres",cabin_filter:"Cabin air filter"},items:[item("general_service","General service","general"),item("cabin_filter","Cabin air filter","climate",{time_only:true,interval_km:null,factory_km:null,remaining_km:null,status:"overdue",remaining_days:-3})],next_items:[{id:"general_service",name:"General service",kinds:["service"],status:"ok",due_date:"2027-06-20",due_km:25000,lead:true,visit:"annual"},{id:"tyres",name:"Tyres",kinds:["inspection","adjustment"],status:"due_soon",due_date:"2027-06-20",due_km:25000,lead:false,visit:"annual"}],history:[{id:"h1",date:"2026-06-20",km:5000,fuel_km:null,items:[{id:"general_service",action:"serviced"}],workshop:"W",cost:120,currency:"EUR",notes:""}],history_total:1,history_offset:0,devices:[{svc:"notify.p",name:"Phone"}]};
  const calls=[];const stage=document.createElement("div");document.body.append(stage);
  const panel={t:(s,...a)=>s.replace(/\{(\d+)\}/g,(m,i)=>a[i]),selected:{vehicle_id:"car"},_hass:{user:{is_admin:true},locale:{language:"en"},connection:{subscribeMessage:async cb=>{return()=>{};}}},config:{},shadowRoot:null,confirmDialog:async()=>true,request:async(op,d)=>{if(op==="maintenance_get")return data;return data;}};
  const page=await mod.mountMaintenance(panel,stage);
  await new Promise(r=>setTimeout(r,300));
  return {ok:true};
 });
 await page.waitForTimeout(500);
 const out=path.resolve(repo,"screenshots",`maintenance-${width}.png`);
 await page.screenshot({path:out,fullPage:true});
 // open item sheet
 await page.evaluate(()=>{const r=document.querySelector('[data-item="cabin_filter"]');if(r)r.click();});
 await page.waitForTimeout(300);
 const out2=path.resolve(repo,"screenshots",`maintenance-sheet-${width}.png`);
 await page.screenshot({path:out2,fullPage:true});
 console.log("saved",out,out2);
 await b.close();server.close();process.exit(0);
})();