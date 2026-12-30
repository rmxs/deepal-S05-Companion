const assert=require('assert');
/* Workspace headers of the Control Center: every workspace sheet has exactly one visible, translated heading (the sheet's own h2)
   and a close control, the headings are distinct, and the header never overflows at 390 and 1440 px. (The Classic "shared page head"
   with a subtitle belonged to the retired pages.) Mocked backend only. */
module.exports=async page=>{
 const nav=require('./cc_nav.cjs');await nav.deep(page);
 const now=Math.floor(Date.now()/1000);
   await page.evaluate(({now})=>{
     const rows=[
       {id:'r1',time:now-60,cat:'security',kind:'locked',title:'Doors locked',sev:'info',icon:'mdi:lock-outline',origin:'direct'},
       {id:'r2',time:now-120,cat:'others',kind:'problem',title:'Tyre pressure warning',sev:'important',icon:'mdi:alert-outline',origin:'direct'},
       {id:'r3',time:now-300,cat:'charging',kind:'charging_end',title:'Charging ended',sev:'info',session:'c1',icon:'mdi:ev-station',origin:'direct',detail:{start_level:40,level:82,minutes:105,kwh:18.4}},
       {id:'r4',time:now-6300,cat:'charging',kind:'charging_start',title:'Charging started',sev:'info',session:'c1',origin:'direct',detail:{level:40}}
     ];
     window.pageMocks={...(window.pageMocks||{}),
       car_log_get:()=>({ready:true,retention_days:30,now,since:now-86400*5,active:[],rows,counts:{security:1,charging:1,others:1},status:{locked:true,doors_total:4,doors_open:0,windows_total:4,windows_open:0,battery:82,range:340,range_unit:'km',charging:false},summary:{},more:false}),
       health_get:()=>({status:'warning',version:'2.1.0',checked:now,counts:{ok:1,warning:1,error:0},checks:[{id:'sensor_batt',title:'Battery level',status:'ok',detail:'Reading 82%'},{id:'plan',title:'Charge plan',status:'warning',detail:'No plan',fix:'Set a plan'}]}),
       plan_debug_get:()=>({available:false})};
   },{now});
   const pages=['notifications','chargers','preconditioning','logs','health'];
   const seen={};
 const kinds=['alerts','sessions','activity','diagnostics','maintenance','tariffs','charger-setup','energy','fuel','plan','charge','schedules','data','card'];
 const titles={};
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:900});
  for(const kind of kinds){
   await nav.close(page);
   try{await nav.open(page,kind);}catch(error){throw new Error(kind+' did not open at '+width+' px: '+error.message);}
   await page.waitForTimeout(250);
   const head=await page.evaluate(()=>{const sheet=window.__dq('.cc-sheet'),hs=[...sheet.querySelectorAll('.sh h2')].filter(h=>h.getClientRects().length),h=hs[0],r=h?.getBoundingClientRect(),s=sheet.getBoundingClientRect();
     return {count:hs.length,text:(h?.textContent||'').trim(),inside:!!r&&r.left>=s.left-1&&r.right<=s.right+1&&r.width>0,close:!!sheet.querySelector('.sh [data-act="close"],.sh [data-act="dismiss"]')};});
   assert.equal(head.count,1,kind+' at '+width+' px: exactly one visible heading '+JSON.stringify(head));
   assert.ok(head.text.length>=3,kind+': the heading has text');
   assert.ok(head.inside,kind+' at '+width+' px: the heading stays inside the sheet '+JSON.stringify(head));
   assert.ok(head.close,kind+': the sheet has a close control');
   if(width===1440)titles[kind]=head.text;else assert.equal(head.text,titles[kind],kind+': the same heading at both widths');
  }
 }
 /* No two workspaces share a heading: a wrong title (the one of the window opened before) shows up as a duplicate. */
 const owner={};
 for(const [kind,text] of Object.entries(titles)){assert.equal(owner[text],undefined,'"'+text+'" is the heading of both '+owner[text]+' and '+kind);owner[text]=kind;}
 /* Car logs: the board of the day with a row for each part of the car and one for warnings. Health sits on its own
    sheet. The page root of both is a plain container (no extra box, border, background or padding). */
 await page.setViewportSize({width:1440,height:1050});
 await nav.close(page);await nav.open(page,'activity');
 await page.waitForFunction(()=>!!window.__dq('.carlog .cb-grid'),null,{timeout:15000});
 const logs=await page.evaluate(()=>{const root=window.__dq('.carlog'),cs=getComputedStyle(root),warn=window.__dqa('.cb-c').at?.(-1)??[...window.__dqa('.cb-c')].pop();
   return {rows:window.__dqa('.cb-n').length,names:window.__dqa('.cb-n').map(n=>n.textContent),warn:warn?.textContent,
     inBox:!!root.closest('.box'),border:cs.borderTopWidth,background:cs.backgroundColor,padding:cs.paddingTop};});
 assert.deepEqual(logs.names,['Unlocked','Charging','Warnings'],'car log: the board draws the rows that have something on the day');
 assert.match(logs.warn,/^\d/,'car log: the warnings row has its count');
 assert.deepEqual({inBox:logs.inBox,border:logs.border,background:logs.background,padding:logs.padding},{inBox:false,border:'0px',background:'rgba(0, 0, 0, 0)',padding:'0px'},'car log: the page root is a plain container');
 await nav.close(page);await nav.open(page,'diagnostics');
 await page.waitForFunction(()=>!!window.__dq('.health'),null,{timeout:15000});
 const hl=await page.evaluate(()=>{const el=window.__dq('.health'),cs=getComputedStyle(el);return {inBox:!!el.closest('.box'),border:cs.borderTopWidth,background:cs.backgroundColor,padding:cs.paddingTop};});
 assert.deepEqual(hl,{inBox:false,border:'0px',background:'rgba(0, 0, 0, 0)',padding:'0px'},'health: the page root is a plain container');
 await nav.close(page);
 await page.setViewportSize({width:1440,height:1050});
 console.log('PASS: every  Control Center workspace has one visible heading inside its sheet and a close control at 1440 and 390 px: '+Object.entries(titles).map(([k,v])=>k+'="'+v+'"').join(', '));
};
