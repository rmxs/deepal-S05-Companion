/* Car logs page: the board of one day (lanes, moments, choosing by tap, slide and key), its days and calendar, push reload and cleanup.
   Everything is mocked and the clock stands still: Thursday 24 December 2026, 20:00 UTC. */
const fs=require("fs"),path=require("path"),http=require("http");
const repo=path.resolve(__dirname,".."),outDir=process.argv[2]||null;
const {chromium}=require(path.join(repo,"node_modules/playwright-core"));
const base=path.join(repo,"custom_components/deepal_companion/frontend");
const mime={".js":"text/javascript; charset=utf-8",".css":"text/css",".svg":"image/svg+xml",".webp":"image/webp",".jpg":"image/jpeg",".png":"image/png"};
const server=http.createServer((q,r)=>{const u=new URL(q.url,"http://x");const rel=u.pathname.startsWith("/deepal_companion/frontend/")?u.pathname.slice(27):null;
 if(rel!==null){const f=path.resolve(base,rel);if(f.startsWith(base)&&fs.existsSync(f)){r.setHeader("Content-Type",mime[path.extname(f)]||"application/octet-stream");r.end(fs.readFileSync(f));return}r.writeHead(404);r.end();return}
 r.setHeader("Content-Type","text/html; charset=utf-8");r.end('<html><body style="margin:0;background:#17191c;color:#eee;font:14px Arial;--card-background-color:#232528;--primary-background-color:#17191c;--primary-text-color:#eee;--secondary-text-color:#aaa;--divider-color:#444;--secondary-background-color:#2c2e32"><div id="stage"></div></body></html>')});

const NOW=Date.UTC(2026,11,24,20)/1000,at=(h,m=0,s=0,d=24)=>Date.UTC(2026,11,d,h,m,s)/1000;
(async()=>{await new Promise(r=>server.listen(0,"127.0.0.1",r));
 let fails=0;const ok=(n,c,more="")=>{console.log(c?"ok  ":"FAIL",n,c?"":more);if(!c)fails++},eq=(a,b,n)=>ok(n,JSON.stringify(a)===JSON.stringify(b),"\n   got  "+JSON.stringify(a)+"\n   want "+JSON.stringify(b));
 /* ── the model alone ── */
 const url="data:text/javascript;base64,"+fs.readFileSync(path.join(base,"companion-car-log.js")).toString("base64"),{carLogBoard,carLogAt}=await import(url);
 const row=(id,time,kind,title,extra={})=>({id,time,cat:"security",kind,title,sev:"info",icon:"mdi:car-door",origin:"direct",...extra});
 const day={start:at(0),end:at(24),now:NOW},closedCar={locked:true,doors_total:4,doors_open:0,windows_total:4,windows_open:0,trunk_open:false,hood_open:false,battery:38,range:150,range_unit:"km",charging:false};
 const VISIT=[row("u",at(17,29,18),"unlocked","Doors unlocked"),row("a",at(17,29,20),"door_open","Front right door opened"),row("b",at(17,29,40),"door_closed","Front right door closed"),row("c",at(17,29,50),"trunk_open","Trunk opened"),row("d",at(17,31),"door_open","Front right door opened"),row("e",at(17,36),"door_closed","Front right door closed"),row("f",at(17,37),"trunk_closed","Trunk closed"),row("l",at(17,47),"locked","Doors locked")];
 const lane=(b,id)=>b.lanes.find(l=>l.id===id),spans=(b,id)=>(lane(b,id)?.spans||[]).map(s=>[s.a,s.b]);
 let b=carLogBoard({rows:VISIT,status:closedCar,trips:[],...day});
 eq(b.moments.map(m=>[m.kind,m.a,m.b,m.rows.length]),[["visit",at(17,29,18),at(17,47),8]],"eight changes are one visit to the car");
 eq([spans(b,"lock"),spans(b,"door"),spans(b,"trunk")],[[[at(17,29,18),at(17,47)]],[[at(17,29,20),at(17,29,40)],[at(17,31),at(17,36)]],[[at(17,29,50),at(17,37)]]],"each part is drawn from its opening to its closing");
 eq(b.lanes.map(l=>l.id+l.count),["lock1","door2","trunk1"],"only the parts with something on the day get a row; hood, climate, petrol, driving, charging and warnings stay away");
 b=carLogBoard({rows:[row("l",at(7),"locked","Doors locked")],carry:[row("x",at(22,0,0,23),"unlocked","Doors unlocked")],status:closedCar,...day});
 eq([spans(b,"lock"),lane(b,"lock").count,lane(b,"trip")],[[[at(0),at(7)]],0,undefined],"open since the evening before: drawn from midnight, not counted again; no driving row without trips");
 b=carLogBoard({rows:[row("w",at(19),"window_open","Rear left window opened")],status:{...closedCar,windows_open:1},...day});eq([spans(b,"window"),b.moments[0].going],[[[at(19),NOW]],true],"still open: until now, never into the future");
 b=carLogBoard({rows:[row("w",at(9),"window_open","Rear left window opened")],status:closedCar,...day});eq([spans(b,"window"),b.moments[0].going],[[[at(9),at(9)]],false],"a closing the car never reported: no length is invented");
 b=carLogBoard({rows:[row("w",at(9,0,0,23),"window_open","Rear left window opened")],status:closedCar,start:at(0,0,0,23),end:at(0),now:NOW});eq(spans(b,"window"),[[at(9,0,0,23),at(0)]],"on an earlier day an open part lasts to the end of that day");
 b=carLogBoard({rows:[row("l",at(9),"locked","Doors locked")],status:closedCar,...day});eq([spans(b,"lock"),lane(b,"lock").count],[[[at(9),at(9)]],0],"a closing without an opening is a mark");
 const charge=(kind,time,detail)=>row(kind,time,kind,kind==="charging_end"?"Charging ended":"Charging started",{cat:"charging",session:"c1",detail});
 b=carLogBoard({rows:[charge("charging_end",at(3),{start_level:20,level:80,minutes:300})],carry:[charge("charging_start",at(22,0,0,23),{level:20})],status:closedCar,...day});eq([spans(b,"charge"),lane(b,"charge").count],[[[at(0),at(3)]],1],"a charge over midnight");
 b=carLogBoard({rows:[charge("charging_start",at(19),{level:20})],status:{...closedCar,charging:true},...day});eq([spans(b,"charge"),b.moments[0].going],[[[at(19),NOW]],true],"a charge that runs");
 b=carLogBoard({rows:[row("k",at(12),"left_unlocked","Left unlocked",{sev:"important"}),row("p",at(13),"problem","Tyre pressure warning",{cat:"others",sev:"important"}),row("q",at(14),"problem","Tyre pressure warning cleared",{cat:"others"}),row("r",at(15),"refuel","Refuelled",{cat:"others"}),row("s",at(16),"precondition","Preconditioning on",{cat:"others",session:"p1"}),row("t",at(16,10),"precondition","Preconditioning stopped",{cat:"others",session:"p1"})],status:closedCar,...day});
 eq([lane(b,"warn").count,lane(b,"fuel").count,spans(b,"climate"),b.moments.length],[2,1,[[at(16),at(16,10)]],5],"warnings count, their end does not; petrol and climate get their rows; nothing is lost");
 b=carLogBoard({rows:VISIT,status:closedCar,trips:[{id:"1",start:at(16,48),end:at(17,19),km:18.4},{id:"0",start:at(23,50,0,23),end:at(0,10),km:9},{id:"9",start:at(20,0,0,23),end:at(21,0,0,23),km:5}],...day});
 eq([spans(b,"trip"),b.moments.map(m=>m.kind)],[[[at(0),at(0,10)],[at(16,48),at(17,19)]],["trip","trip","visit"]],"drives of the day, one of them over midnight; the one of the evening before is not here");
 eq([carLogAt(b,at(17)).kind,carLogAt(b,at(17,30)).kind,carLogAt(b,at(5)).a,carLogAt(b,at(17,30),"trip").a,carLogAt(b,at(9),"window").kind,carLogAt({moments:[]},1)],["trip","visit",at(0),at(16,48),"trip",null],"a tap finds what was there, else the nearest; a tapped row answers for itself");

 /* Valet lanes: first row on days with a session, cut at midnight, active to now, its own moment */
 const VSTART=at(23,10,0,23),VEND=at(1,30,0,24),VS=[{id:"v1",start:VSTART,end:VEND,distance:2.3,unit:"km",battery_start:78,battery_end:76,openings:2,notifications:2,timeline:[{kind:"handover",time:VSTART},{kind:"received",time:VEND}]}];
 b=carLogBoard({rows:[],status:closedCar,trips:[],valet:VS,start:at(0,0,0,23),end:at(0,0,0,24),now:NOW});
 eq([b.lanes[0].id,lane(b,"valet").count,spans(b,"valet")],["valet",1,[[VSTART,at(0,0,0,24)]]],"the Valet lane comes first on a day with a session, cut at midnight");
 eq(b.moments.map(m=>[m.kind,m.a,m.b]),[["valet",VSTART,at(0,0,0,24)]],"the Valet session is its own moment");
 b=carLogBoard({rows:[],status:closedCar,trips:[],valet:VS,start:at(0,0,0,24),end:at(0,0,0,25),now:NOW});
 eq([lane(b,"valet").count,spans(b,"valet")],[1,[[at(0,0,0,24),VEND]]],"the next day shows the rest of the session");
 b=carLogBoard({rows:[],status:closedCar,trips:[],valet:[{...VS[0],end:null}],start:at(23,0,0,24),end:at(0,0,0,26),now:at(23,30,0,24)});
 eq([lane(b,"valet").count,spans(b,"valet"),b.moments[0].going],[1,[[at(23,0,0,24),at(23,30,0,24)]],true],"an active session runs to now");
 b=carLogBoard({rows:[],status:closedCar,trips:[],valet:[],start:at(0,0,0,23),end:at(0,0,0,24),now:NOW});
 eq(lane(b,"valet"),undefined,"no Valet lane on a day without a session");
 /* ── the page ── */
 const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:390,height:900},hasTouch:true});const errs=[];page.on("pageerror",e=>errs.push(e.message));
 await page.clock.setFixedTime(NOW*1000);
 await page.goto("http://127.0.0.1:"+server.address().port);await page.addScriptTag({url:"/deepal_companion/frontend/companion-card.js"});
 /* the settings page's own stylesheet, so that colours and drawings are the real ones */
 await page.addStyleTag({content:fs.readFileSync(path.join(base,"companion-panel.css"),"utf8").replace(/:host\(([^)]*)\)/g,":root$1").replace(/:host/g,":root")});
 await page.evaluate(async({VISIT,status,NOW,Y})=>{
  window.calls=[];window.requests=[];window.carStatus=status;window.trips={available:true,rows:[{id:"1",start:Y+60480,end:Y+62340,km:18.4,battery_start:44,battery_end:38}]};
  const r=(id,time,cat,kind,title,extra={})=>({id,time,cat,kind,title,sev:"info",icon:"mdi:information-outline",origin:"direct",...extra});
  window.baseRows=[...VISIT,r("c1",Y+33000,"charging","charging_start","Charging started",{session:"c",detail:{level:42}}),r("c2",Y+45000,"charging","charging_end","Charging ended",{session:"c",detail:{start_level:42,level:80,minutes:200,kwh:18.4}}),
   r("y1",Y-40000,"security","unlocked","Doors unlocked"),r("y2",Y-39000,"security","locked","Doors locked"),r("o",Y-86400*5+40000,"others","problem","Tyre pressure warning",{sev:"important",late:true})];
  window.view={ready:true,retention_days:30,now:NOW,since:NOW-86400*30,active:[{key:"w_tpms",title:"Tyre pressure warning",sev:"important",since:NOW-600,origin:"direct"}],rows:window.baseRows};window.old=false;
  const panel={selected:{vehicle_id:"v1"},_hass:{locale:{language:"en",time_format:"24",date_format:"DMY"},config:{time_zone:"UTC",currency:"EUR"},connection:{async subscribeMessage(cb,msg){window.push=cb;window.subMsg=msg;return()=>{window.unsubbed=true}}}},
   t:(key,...args)=>String(key).replace(/\{(\d+)\}/g,(_,i)=>args[i]),
   async request(op,params){window.calls.push(op);if(window.broken)throw Error("No answer");if(op==="trips_list"){window.tripsAsked=params;return structuredClone(window.trips)}if(op!=="car_log_get")throw Error("Unexpected "+op);window.requests.push(structuredClone(params));if(window.hold)await window.hold;
    const v=structuredClone(window.view),inDay=x=>window.old||(x.time>=params.start&&x.time<params.end);let rows=v.rows.filter(inDay).sort((a,b)=>b.time-a.time);if(params.before)rows=rows.filter(x=>x.time<params.before);
    v.rows=rows.slice(0,params.limit);v.more=rows.length>params.limit;v.next_before=v.more?v.rows.at(-1).time:null;if(!window.old)v.carry=[];v.status=structuredClone(window.carStatus);return v}};
  const {mountCarLog}=await import("/deepal_companion/frontend/companion-car-log.js");window.panel=panel;window.mount=mountCarLog;window.handle=await mountCarLog(panel,document.getElementById("stage"));
  window.txt=s=>document.querySelector(s)?.innerText.replace(/\s+/g," ").trim()??null;window.$=s=>document.querySelector(s);window.$$=s=>[...document.querySelectorAll(s)];
 },{VISIT,status:closedCar,NOW,Y:at(0)});
 const q=(f,a)=>page.evaluate(f,a),wait=()=>page.waitForTimeout(60),tap=async s=>{await page.click(s);await wait();},has=(s,...w)=>q(([s,w])=>w.filter(x=>!(window.txt(s)||"").includes(x)),[s,w]);
 ok("subscribes to the car log push",await q(()=>window.subMsg?.type==="deepal_companion/subscribe_car_log"));
 eq(await q(()=>[requests.length,requests[0].start,requests[0].end,requests[0].limit]),[1,at(0),at(24),100],"asks for today, from midnight to midnight");
 eq(await has(".carlog-status","Secured now","locked, all closed, 38%"),[],"one line says how the car is now");
 eq(await q(()=>txt(".carlog-alert strong")),"Tyre pressure warning","a warning that lasts is shown");
 eq(await q(()=>[txt(".carlog-top .dk-period b"),txt(".carlog-top .dk-period small"),$("[data-tr=step][data-v='1']").disabled]),["Today","Thursday, 24 December",true],"the page opens at today and cannot go past it");
 eq(await q(()=>$$(".cb-n").map((n,i)=>n.textContent+" "+$$(".cb-c")[i].textContent)),["Unlocked 1×","Doors 2×","Trunk 1×","Driving 1×","Charging 1×"],"the rows with their counts; empty categories are not drawn");
 ok("each row shows the card's own drawing",await q(()=>$$(".cb-i").every(i=>!!i.querySelector(".cb-ico svg"))&&!document.querySelector(".cb-grid [icon^='mdi:']")));
 eq(await q(()=>$$(".cb-axis small").map(n=>n.textContent)),["00","06","12","18","24"],"the hours below follow the Home Assistant time format");
 eq(await q(()=>[txt(".cb-h b"),txt(".cb-h small"),$$(".cb-facts li").map(n=>n.innerText.replace(/\s+/g," ").trim())]),["17:29 to 17:47","18 minutes",["Unlocked, then locked 17:29 – 17:47","Front right door, 2 times 17:29 – 17:36","Trunk 17:29 – 17:37"]],"the latest moment is open: what, how often and when");
 ok("every bar and drawing has its colour",await q(()=>$$(".cb-track>b").length===6&&$$(".cb-track>b").every(b=>!["rgba(0, 0, 0, 0)","transparent"].includes(getComputedStyle(b).backgroundColor))&&$$(".carlog svg").every(s=>getComputedStyle(s).fill==="none")),await q(()=>JSON.stringify([$$(".cb-track>b").map(b=>getComputedStyle(b).backgroundColor),$$(".carlog svg").map(s=>getComputedStyle(s).fill)])));
 ok("every row has a visible track with quarter lines",await q(()=>$$(".cb-track").every(n=>{const c=getComputedStyle(n);return c.backgroundImage.includes("gradient")&&c.backgroundColor!=="rgba(0, 0, 0, 0)"})));
 if(process.env.CAR_LOG_SHOT)await page.screenshot({path:process.env.CAR_LOG_SHOT});
 const box=async()=>q(()=>{const r=$(".cb-touch").getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}});let g=await box();const X=h=>g.x+g.w*h/24;
 await page.mouse.click(X(11),g.y+g.h*4.5/5);await wait();eq([await q(()=>txt(".cb-h b")),await has(".cb-facts","Charging ended at 80%","+18.4 kWh","42% → 80%","3 h 20 min")],["09:10 to 12:30",[]],"a tap on the board opens the charge with its energy");
 await page.mouse.move(X(11),g.y+20);await page.mouse.down();await page.mouse.move(X(17),g.y+20,{steps:6});await page.mouse.up();await wait();eq([await q(()=>txt(".cb-h b")),await has(".cb-facts","18.4 km","44 → 38%")],["16:48 to 17:19",[]],"sliding to 17:00 opens the drive");
 ok("a slide sideways chooses, up and down scrolls the page",await q(()=>getComputedStyle($(".cb-touch")).touchAction==="pan-y"));
 await page.focus(".cb-touch");await page.keyboard.press("Home");eq(await q(()=>[$(".cb-touch").getAttribute("aria-valuetext"),$(".cb-touch").getAttribute("aria-valuemax")]),["Charging, 09:10 to 12:30","3"],"the arrow keys and Home and End work, and a screen reader hears the moment");
 await page.keyboard.press("ArrowRight");await page.keyboard.press("ArrowRight");eq(await q(()=>[$(".cb-touch").getAttribute("aria-valuenow"),$(".cb-touch").getAttribute("aria-valuemax")]),["3","3"],"to the last moment and no further");
 /* on a small screen the page is scrolled down: the board stays under the finger when the next moment has fewer lines */
 const small=page.viewportSize();await page.setViewportSize({width:320,height:420});
 const jumps=await q(async()=>{const s=document.scrollingElement,tops=[],see=()=>tops.push(Math.round($(".cb-grid").getBoundingClientRect().top)),press=key=>{$(".cb-touch").dispatchEvent(new KeyboardEvent("keydown",{key,bubbles:true,cancelable:true}));see();};
  $("[data-tr=all]").click();s.scrollTop=s.scrollHeight;const scrolled=s.scrollTop>0;see();$("[data-tr=all]").click();see();press("ArrowLeft");press("ArrowLeft");press("ArrowRight");press("ArrowRight");s.scrollTop=0;return [scrolled,new Set(tops).size,tops.length];});
 eq(jumps,[true,1,6],"the board does not move between moments");await page.setViewportSize(small);
 /* the approved picture: the calendar before the right arrow, lines between the rows, one solid marker, no arrows in the card, a link row, nothing below */
 eq(await q(()=>{const x=s=>$(s).getBoundingClientRect(),st=s=>getComputedStyle($(s)),cur=x(".cb-cur"),tk=x(".cb-track");return [x("[data-tr=cal]").right<x("[data-tr=step][data-v='1']").left,$$(".cb-rule").length,cur.width,st(".cb-cur").borderTopWidth,cur.left>tk.left&&cur.right<tk.right,$$(".cb-card .dk-rb").length,st(".cb-all").borderTopWidth+" "+st(".cb-all").borderLeftWidth,st(".cb-all").color!==st(".cb-h").color,!!$(".cb-all .dk-chev"),$(".carlog-end").textContent];}),[true,4,2,"0px",true,0,"1px 0px",true,true,""],"the board looks like the approved design");
 await tap("[data-tr=all]");eq(await q(()=>[$("[data-tr=all]").getAttribute("aria-expanded"),$$(".tl-steps li").length,$$(".tl-steps time")[0].textContent,$$(".tl-steps time").at(-1).textContent]),["true",8,"17:47:00","17:29:18"],"every change with its time, to the second");
 const n=await q(()=>calls.length);await q(()=>push({vehicle_id:"other"}));await page.waitForTimeout(400);eq(await q(()=>calls.length),n,"a push for another vehicle is ignored");
 await q(()=>{for(let i=0;i<5;i++)push({vehicle_id:"v1"})});await page.waitForTimeout(500);eq(await q(()=>[calls.length,$$(".tl-steps li").length]),[n+1,8],"a burst of pushes is one request, and what was open stays open");
 await q(()=>{carStatus={...carStatus,locked:false,windows_open:1};push({})});await page.waitForTimeout(500);eq(await has(".carlog-status","Not secured now","unlocked, 1 window open"),[],"the line on top follows the car");
 /* days */
 await tap("[data-tr=step][data-v='-1']");await wait();eq(await q(()=>[txt(".carlog-top .dk-period b"),requests.at(-1).start,txt(".cb-h b")]),["Yesterday",at(0,0,0,23),"12:53 to 13:10"],"a day back");
 await tap("[data-tr=step][data-v='-1']");await wait();ok("a day without events says so",(await q(()=>txt(".carlog-pick"))).includes("Nothing happened on this day."));ok("an empty day has no board at all",await q(()=>!$(".cb-grid")&&!$(".cb-axis")&&!$(".cb-track")));
 await tap("[data-tr=cal]");eq(await q(()=>[$$("[data-tr=pick]").length,$$("[data-tr=pick]:not(:disabled)").length,$$("input").length,txt(".tr-month .dk-period b")]),[31,24,0,"December 2026"],"the calendar opens in the page, without a native date field and without the days to come");
 await tap("[data-tr=month][data-v='-1']");eq(await q(()=>[$$("[data-tr=pick]:not(:disabled)")[0].dataset.v,$("[data-tr=month][data-v='-1']").disabled]),["2026-11-25",true],"it ends where the log ends");
 await tap("[data-tr=month][data-v='1']");await page.focus("[data-v='2026-12-20']");await page.keyboard.press("ArrowLeft");await page.keyboard.press("Enter");await wait();eq([await q(()=>[!!$(".tr-month"),requests.at(-1).start]),await has(".carlog-pick","Tyre pressure warning","Noticed after the connection returned")],[[false,at(0,0,0,19)],[]],"arrow keys and Enter choose a day; one tap is enough and closes it");
 /* a late answer of another day, many events, an older server, trips that fail */
 await q(()=>{window.hold=new Promise(r=>window.free=r)});await page.click("[data-tr=step][data-v='1']");await page.click("[data-tr=step][data-v='1']");ok("while a day loads the board of another day is not shown",await q(()=>!$(".cb-grid")&&txt(".carlog-pick")==="Loading…"));
 await q(()=>{const f=free;window.hold=null;f()});await page.waitForTimeout(200);eq(await q(()=>requests.at(-1).start),at(0,0,0,21),"the last chosen day wins over a late answer");
 await tap("[data-tr=cal]");await tap("[data-v='2026-12-24'][data-tr=pick]");
 await q(Y=>{view.rows=Array.from({length:260},(_,i)=>({id:"p"+i,time:Y+3600+i*60,cat:"others",kind:"problem",title:"Row "+i,sev:"important",origin:"direct"}));requests.length=0;push({})},at(0));await page.waitForTimeout(700);
 eq(await q(()=>[requests.length,requests[1].before>0,$$(".cb-c").at(-1).textContent]),[3,true,"260×"],"a day with 260 events arrives whole, in three pages");
 await q(()=>{window.old=true;view.rows=baseRows;requests.length=0;push({})});await page.waitForTimeout(600);eq(await q(()=>$$(".cb-c").map(n=>n.textContent)),["1×","2×","1×","1×","1×"],"a server from before this version sends more days: only this one is drawn");await q(()=>{window.old=false});
 await q(()=>{window.trips={available:false,rows:[]};});await tap("[data-tr=step][data-v='-1']");await tap("[data-tr=step][data-v='1']");await wait();ok("without trips there is no driving row",await q(()=>!$$(".cb-n").some(x=>x.textContent==="Driving")));
 await q(()=>{window.broken=true});await tap("[data-tr=step][data-v='-1']");await wait();ok("an error is said in words, with Try again",await q(()=>txt(".carlog-pick").includes("Try again")&&!$(".cb-grid")));await q(()=>{window.broken=false});await tap("[data-tr=retry]");await wait();ok("and Try again works",await q(()=>!!$(".cb-grid")));
 /* one category only: one row, its own window drawing, tap and slide still pick it; a new lane does not move the page */
 await q(t=>{view.rows=[{id:"w1",time:t,cat:"security",kind:"window_open",title:"Rear left window opened",sev:"info",icon:"mdi:car-door",origin:"direct"}];carStatus={...carStatus,locked:true,windows_open:1};trips={available:true,rows:[]};handle.destroy();},at(19));
 await q(async()=>{window.handle=await mount(panel,$("#stage"))});await wait();
 eq(await q(()=>[$$(".cb-n").map(n=>n.textContent),$$(".cb-c").map(n=>n.textContent),$$(".cb-rule").length]),[["Windows"],["1×"],0],"one category with something on the day is the only row");
 ok("the windows row shows a car window, not the window of a house",await q(()=>$(".cb-i").innerHTML.includes(__DEEPAL_COMPANION_UI.ico("windowclosed").match(/ d="[^"]+"/)[0])&&!document.querySelector("[icon^='mdi:window']")));
 const oneBox=await q(()=>{const r=$(".cb-touch").getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}});
 await page.mouse.click(oneBox.x+oneBox.w*19/24,oneBox.y+oneBox.h/2);await wait();
 eq(await q(()=>txt(".cb-h b")),"since 19:00","a tap on a one-row board opens its moment");
 await page.mouse.move(oneBox.x+oneBox.w*19/24,oneBox.y+oneBox.h/2);await page.mouse.down();await page.mouse.move(oneBox.x+oneBox.w*20.5/24,oneBox.y+oneBox.h/2,{steps:4});await page.mouse.up();await wait();
 eq(await q(()=>txt(".cb-h b")),"since 19:00","sliding on a one-row board still finds the moment");
 await page.setViewportSize({width:390,height:420});
 const laneJump=await q(()=>new Promise(done=>{const s=document.scrollingElement,top=()=>Math.round($(".cb-grid").getBoundingClientRect().top);s.scrollTop=s.scrollHeight;const y0=s.scrollTop,t0=top();
  view.rows.push({id:"h1",time:view.now-27000,cat:"security",kind:"hood_open",title:"Bonnet opened",sev:"info",origin:"direct"});push({});setTimeout(()=>done([$$(".cb-n").map(n=>n.textContent),y0===s.scrollTop,t0===top()]),450);}));
 eq(laneJump,[["Windows","Hood"],true,true],"a new lane arrives without moving the page");
 await page.setViewportSize({width:390,height:900});
 /* an empty day after rows: no board remains */
 await q(()=>{view.rows=[];carStatus={...carStatus,windows_open:0};push({})});await page.waitForTimeout(500);
 eq(await q(()=>[!!$(".cb-grid"),txt(".carlog-pick")]),[false,"Nothing has happened today yet."],"a day that becomes empty draws no board and keeps the sentence");
 /* the formats of Home Assistant, and an unknown currency */
 await q(Y=>{handle.destroy();panel._hass={...panel._hass,locale:{language:"en",time_format:"12",date_format:"MDY",number_format:"decimal_comma"}};view.rows=[...baseRows,{id:"11",time:Y+70000,cat:"others",kind:"refuel",title:"Refuelled",sev:"info",origin:"direct",detail:{litres:20.5,total:31.5,currency:"XX1"}}];},at(0));await q(async()=>{window.handle=await mount(panel,$("#stage"))});await wait();
 eq([await q(()=>$$(".cb-axis small").length),await has(".cb-card","7:26","PM","31,50 XX1","20,5 L")],[3,[]],"12-hour clock, fewer hour marks, decimal comma, and an unknown currency keeps its code");
 /* fits every width and language, every target is large enough */
 const langs=["de","el","es","it"];for(const l of langs)await page.addScriptTag({url:"/deepal_companion/frontend/lang/"+l+".js"});
 for(const l of ["en",...langs])for(const w of [320,390,1000]){
  await page.setViewportSize({width:w,height:900});await q(l=>{handle.destroy();panel._hass={...panel._hass,locale:{language:l,time_format:"24",date_format:"DMY"}};const d=window.__DEEPAL_COMPANION_LANGS?.[l]?.dict||{};panel.t=(k,...a)=>String(d[k]??k).replace(/\{(\d+)\}/g,(_,i)=>a[i]);carStatus={...carStatus,locked:true,windows_open:0};view.rows=baseRows;trips={available:true,rows:[{id:"1",start:view.now-11520,end:view.now-9660,km:18.4}]}},l);await q(async()=>{window.handle=await mount(panel,$("#stage"))});await wait();await tap("[data-tr=all]");await tap("[data-tr=cal]");
  const bad=await q(()=>[document.documentElement.scrollWidth>innerWidth?"page":"",...$$(".cb-n").filter(n=>n.scrollWidth>n.clientWidth+1||n.getBoundingClientRect().height>47.5).map(n=>"name "+n.textContent),$(".cb-track").getBoundingClientRect().width<110?"track "+$(".cb-track").getBoundingClientRect().width:"",...$$(".carlog button").filter(b=>{const r=b.getBoundingClientRect();return r.height<43.5||(r.width<43.5&&!b.matches("[data-tr=pick]"))}).map(b=>"small "+b.dataset.tr),...$$(".carlog *").filter(n=>/uppercase|capitalize/.test(getComputedStyle(n).textTransform)).map(n=>"capitals "+n.className)].filter(Boolean));
  eq(bad,[],l+" at "+w+": nothing sticks out, names on one line, large targets");
  if(outDir&&w===390){await tap("[data-tr=cal]");await tap("[data-tr=all]");await page.screenshot({path:path.join(outDir,"carlog-"+l+".png"),fullPage:true});}
 }
 /* Valet card: the real start and end (also over midnight), its summary rows, timeline toggle */
 const VPAGE={start:at(23,10,0,23),parked:at(23,20,0,23),opened:at(0,45,0,24),end:at(1,30,0,24)};
 await q(v=>{window.view.valet=[{id:"vs1",start:v.start,end:v.end,distance:2.3,unit:"km",battery_start:78,battery_end:76,openings:2,notifications:2,timeline:[{kind:"handover",time:v.start},{kind:"parked",time:v.parked},{kind:"unlocked_open",roles:["door_fl"],time:v.opened},{kind:"received",time:v.end}]}];window.panel._hass={...window.panel._hass,locale:{language:"en",time_format:"24",date_format:"DMY"}};window.panel.t=(k,...a)=>String(k).replace(/\{(\d+)\}/g,(_,i)=>a[i]);window.view.rows=window.baseRows;window.trips={available:true,rows:[]};window.carStatus={locked:true,doors_total:4,doors_open:0,windows_total:4,windows_open:0,trunk_open:false,hood_open:false,battery:38,range:150,range_unit:"km",charging:false};handle.destroy();},VPAGE);
 await q(async()=>{window.handle=await mount(panel,$("#stage"))});await wait();
 eq(await q(()=>$$(".cb-n").map((n,i)=>n.textContent+" "+$$(".cb-c")[i].textContent)[0]),"Valet 1×","the Valet row is shown first with its count");
 await page.focus(".cb-touch");await page.keyboard.press("Home");await wait();
 eq([await q(()=>txt(".cb-h b")),await q(()=>txt(".cb-h small")),await has(".cb-facts","Trip 2.3 km","Battery 78 → 76%","Openings 2","Notifications 2")],["23 Dec, 23:10 – 24 Dec, 01:30","Valet, 2 hours 20 minutes",[]],"the card shows the real times over midnight with both dates and the summary rows");
 await tap("[data-tr=all]");eq(await q(()=>[$$(".tl-steps li").length,txt(".tl-steps li:first-child span:last-of-type"),txt(".tl-steps li:last-child time"),txt(".tl-steps li:first-child time")] ),[4,"You handed it over","24 Dec, 01:30:00","23 Dec, 23:10:00"],"the timeline opens oldest first and dates the events of a session over days");
 await q(()=>{window.view.valet=[]});
 /* a session over several days: both dates, days and hours, dates in the timeline, fits 320 px */
 const LONG={start:at(20,0,0,22),parked:at(20,10,0,22),opened:at(9,0,0,23),end:at(19,0,0,24)};
 await q(v=>{window.view.valet=[{id:"vs2",start:v.start,end:v.end,distance:41.2,unit:"km",battery_start:80,battery_end:52,openings:3,notifications:5,timeline:[{kind:"handover",time:v.start},{kind:"parked",time:v.parked},{kind:"unlocked_open",roles:["door_fl"],time:v.opened},{kind:"received",time:v.end}]}];window.view.rows=[];handle.destroy();},LONG);
 await q(async()=>{window.handle=await mount(panel,$("#stage"))});await wait();
 eq([await q(()=>txt(".cb-h b")),await q(()=>txt(".cb-h small"))],["22 Dec, 20:00 – 24 Dec, 19:00","Valet, 1 day 23 hours"],"a session over days shows both dates and the duration in days and hours");
 await tap("[data-tr=all]");eq([await q(()=>txt(".tl-steps li:first-child time")),await q(()=>txt(".tl-steps li:last-child time"))],["22 Dec, 20:00:00","24 Dec, 19:00:00"],"the changes of a session over days show the date");
 await page.setViewportSize({width:320,height:900});
 ok("the multi-day Valet card fits 320 px",await q(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll(".carlog-pick .cb-h b,.carlog-pick .cb-h small,.carlog-pick .tl-steps time")].every(n=>{const r=n.getBoundingClientRect(),p=document.querySelector(".carlog-pick").getBoundingClientRect();return r.left>=p.left-1&&r.right<=p.right+1})),await q(()=>JSON.stringify([innerWidth,document.documentElement.scrollWidth,[...document.querySelectorAll(".carlog-pick .cb-h b,.carlog-pick .cb-h small,.carlog-pick .tl-steps time")].map(n=>{const r=n.getBoundingClientRect(),p=document.querySelector(".carlog-pick").getBoundingClientRect();return [n.textContent,Math.round(r.left-p.left),Math.round(r.right-p.right)]})])));
 await page.setViewportSize(small);
 /* an active session says since when, not a start–end pair; a date when it began on another day */
 await q(v=>{window.view.valet=[{id:"vs3",start:v.start,end:null,distance:8.4,unit:"km",battery_start:70,battery_end:66,openings:1,notifications:1,timeline:[{kind:"handover",time:v.start},{kind:"parked",time:v.parked}]}];window.view.rows=[];handle.destroy();},{start:at(16,0,0,24),parked:at(16,8,0,24)});
 await q(async()=>{window.handle=await mount(panel,$("#stage"))});await wait();
 eq([await q(()=>txt(".cb-h b")),await q(()=>txt(".cb-h small"))],["since 16:00","Valet, 4 hours"],"an active session shows since when and keeps the duration");
 await q(v=>{window.view.valet=[{...window.view.valet[0],start:v}];handle.destroy();},at(23,10,0,23));
 await q(async()=>{window.handle=await mount(panel,$("#stage"))});await wait();
 eq(await q(()=>txt(".cb-h b")),"since 23 Dec, 23:10","an active session begun on another day shows the date");
 /* a short session: the minutes match the clock times it shows (10:37:11 to 10:40:10 is 3 minutes), and it is the only row */
 await q(v=>{window.view.valet=[{id:"vs4",start:v.start,end:v.end,distance:1.1,unit:"km",battery_start:70,battery_end:70,openings:0,notifications:0,timeline:[{kind:"handover",time:v.start},{kind:"received",time:v.end}]}];window.view.rows=[];handle.destroy();},{start:at(10,37,11),end:at(10,40,10)});
 await q(async()=>{window.handle=await mount(panel,$("#stage"))});await wait();
 eq([await q(()=>txt(".cb-h b")),await q(()=>txt(".cb-h small")),await q(()=>$$(".cb-n").map(n=>n.textContent))],["10:37 – 10:40","Valet, 3 minutes",["Valet"]],"a short session counts the minutes of the clock and is the only row");
 await q(()=>{window.view.valet=[];window.view.rows=window.baseRows});
 /* two pages, empty, destroyed */
 await q(async()=>{const s=document.createElement("div");s.id="stage2";document.body.append(s);window.handle2=await mount(panel,s)});ok("two mounted car logs share no element id",await q(()=>{const ids=$$(".carlog [id]").map(n=>n.id);return new Set(ids).size===ids.length}));await q(()=>{handle2.destroy();$("#stage2").remove();window.unsubbed=false});
 await q(()=>{view.ready=false});await q(async()=>{handle.destroy();window.handle=await mount(panel,$("#stage"))});ok("a log that does not run says what to do",await q(()=>!!$(".cp-empty")&&!$(".cb-grid")));
 await q(()=>{window.unsubbed=false;handle.destroy()});ok("destroy stops listening and removes the page",await q(()=>window.unsubbed===true&&!document.querySelector(".carlog")));
 ok("nothing but reading",await q(()=>[...new Set(calls)].sort().join()==="car_log_get,trips_list"));
 ok("no page errors",errs.length===0,errs.join());
 await browser.close();server.close();console.log(fails?fails+" failed":"PASS: car logs board");process.exit(fails?1:0)})();
