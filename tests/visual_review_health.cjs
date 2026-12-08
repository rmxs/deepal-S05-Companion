const fs=require("fs"),path=require("path"),http=require("http");
const repo=path.resolve(__dirname,"..");
const {chromium}=require(path.join(repo,"node_modules/playwright-core"));
const base=path.join(repo,"custom_components/deepal_companion/frontend");
const mime={".js":"text/javascript; charset=utf-8",".css":"text/css",".svg":"image/svg+xml",".webp":"image/webp"};
const server=http.createServer((q,r)=>{const u=new URL(q.url,"http://x");const rel=u.pathname.startsWith("/deepal_companion/frontend/")?u.pathname.slice(27):null;
 if(rel!==null){const f=path.resolve(base,rel);if(f.startsWith(base)&&fs.existsSync(f)){r.setHeader("Content-Type",mime[path.extname(f)]||"application/octet-stream");r.end(fs.readFileSync(f));return}r.writeHead(404);r.end();return}
 r.setHeader("Content-Type","text/html");r.end('<html><body style="margin:0;background:#17191c;color:#eee;font:14px Arial;--card-background-color:#232528;--primary-background-color:#17191c;--primary-text-color:#eee;--secondary-text-color:#aaa;--divider-color:#42464a;--primary-color:#29c99a"><div id="stage"></div></body></html>')});
(async()=>{await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const width=Number(process.argv[2]||390);
 const b=await chromium.launch({headless:true});const page=await b.newPage({viewport:{width,height:900}});const errs=[];page.on("pageerror",e=>errs.push(e.message));
 await page.goto("http://127.0.0.1:"+server.address().port);
 await page.addScriptTag({url:"/deepal_companion/frontend/companion-card.js"});
 // Use health module mount approach from test_health_plan
 const res=await page.evaluate(async()=>{
  const now=Math.floor(Date.now()/1000);
  window.health={status:"error",version:"1.0.1",checked:now,counts:{ok:2,warning:1,error:1},checks:[
   {id:"sensor_batt",status:"ok",title:"Battery level",detail:"sensor.s05_battery_level"},
   {id:"sensor_odo",status:"ok",title:"Odometer",detail:"sensor.s05_odometer"},
   {id:"sensor_ac",status:"error",title:"AC charge current",detail:"Sensor unavailable",fix:"Check the sensor in Home Assistant"},
   {id:"plan",status:"warning",title:"Charge plan",detail:"2 plans are active. The app shows only the newest one.",detail_key:"{0} plans are active. The app shows only the newest one.",args:["2"],fix:"Open this row to see the plans the car reports and the recent plan commands."}],
   sensors:{counts:{missing:1,unavailable:1,ok:2,disabled:1,not_used:1},rows:[
    {entity:"binary_sensor.s05_plug",role:"plug",name:null,label:"Charger plugged",state:null,unit:null,status:"missing",last_updated:null,disabled:false},
    {entity:"sensor.s05_ac_charge_current",role:"ac",name:"S05 AC charge current",label:"S05 AC charge current",state:"unavailable",unit:"A",status:"unavailable",last_updated:now-3*3600,disabled:false},
    {entity:"sensor.s05_battery_level",role:"batt",name:"S05 Battery level",label:"S05 Battery level",state:"82",unit:"%",status:"ok",last_updated:now-120,disabled:false}]}};
  const panel={selected:{vehicle_id:"v1"},_hass:{locale:{language:"en",time_format:"24"},config:{time_zone:"Europe/Athens"},connection:{async subscribeMessage(cb,msg){return()=>{}}}},t:(key,...args)=>String(key).replace(/\{(\d+)\}/g,(_,i)=>args[i]),setHealthResult(){},status(){},async request(op,data){if(op==="health_get")return structuredClone(window.health);throw Error("Unexpected "+op);}};
  const {mountHealth}=await import("/deepal_companion/frontend/companion-health.js");
  const stage=document.getElementById("stage");window.stage=stage;window.panel=panel;
  window.handle=await mountHealth(panel,stage);
  return {ok:true};
 });
 await page.waitForTimeout(500);
 const out=path.resolve(repo,"screenshots",`health-${width}.png`);
 await page.screenshot({path:out,fullPage:true});
 console.log("saved",out);
 await b.close();server.close();process.exit(0);
})();