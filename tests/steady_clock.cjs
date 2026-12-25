/* The clock of the browser tests: every run starts on Wednesday 23 December 2026, 10:00 UTC, and time then runs on as usual.
   Tests that say "today", "this week" or "last month" therefore give the same answer at midnight, on a Monday and on the first of
   a month. Only Date moves; timers, animations and performance.now() are the real ones. The page and the Node side of a test
   share the same clock, because some tests compare the two.
   TEST_CLOCK=2026-12-28T00:20:00Z starts at another moment, to look for a check that depends on the hour. */
const start=Date.parse(process.env.TEST_CLOCK||"2026-12-23T10:00:00Z");
if(!Number.isFinite(start))throw Error("TEST_CLOCK is not a date: "+process.env.TEST_CLOCK);
const offset=start-Date.now();
function shiftDate(offset){
 const Real=Date,realNow=Real.now,now=()=>realNow()+offset;
 Real.now=now; /* an ordinary property: a test may still put its own Date.now in place and back */
 globalThis.Date=Real.prototype.constructor=new Proxy(Real,{
  construct:(target,args,self)=>Reflect.construct(target,args.length?args:[now()],self===globalThis.Date?target:self),
  apply:()=>new Real(now()).toString(),
 });
}
let shifted=false;
/* steadyClock(page) before the page is opened: moves the clock of the page, and once per process that of the test itself. */
module.exports=async page=>{if(!shifted){shifted=true;shiftDate(offset);}await page.addInitScript(shiftDate,offset);};
