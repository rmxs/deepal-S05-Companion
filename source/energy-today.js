/* The Today tab: the first page of the Energy window. The live vehicle state is drawn at once; what is still without a
   price, this month's cost and the last seven days follow as their own reads arrive, each in its own block, so a slow
   history never holds back the rest.
   Money is the backend's (expenses_get): unknown stays "—", and the cost per km appears only when the backend gives it.
   The distance bars are kilometres of any kind; a mark names the days on which petrol was used (the car reports no
   electric or petrol share of a distance). */
const TODAY_USUAL_DAYS=28,TODAY_MIN_DAYS=7,TODAY_MIN_KM=50,TODAY_PRICE_DAYS=30,TODAY_PRICE_ROWS=3,TODAY_WEEK_TTL_MS=600000; /* the 30 days are the shared period "d30", which Show more opens */
/* the usual distance of a day: every calendar day of the last four weeks counts, days without a drive too; null while less
   than a week is known or hardly anything was driven, so no guess is shown */
function todayUsualKm(m,k=1){
  const first=m?.firstReading;if(!Number.isFinite(first))return null;
  const today=m.days[m.days.length-1]?.t,full=m.days.filter(d=>d.t>=first&&d.t<today); /* whole days only: today is not over */
  const km=full.reduce((a,d)=>a+(d.km>0?d.km:0),0);
  return full.length>=TODAY_MIN_DAYS&&km>=TODAY_MIN_KM*k?km/full.length:null;
}
const todayNum=(x,n,d=0)=>new Intl.NumberFormat(x.fmt?.numberLocale||x.lang||"en",{maximumFractionDigits:d,minimumFractionDigits:d}).format(n);
const todayDay=(x,t)=>{const k=x.fmt.dayStart(t);return k===x.fmt.dayStart(x.now)?T("Today"):k===x.fmt.dayStart(x.now,-1)?T("Yesterday"):x.fmt.dm(t);};
const todayLeft=n=>n>=60?Math.floor(n/60)+T("h")+" "+n%60+"′":n+"′";
/* the live state: while charging, the progress and the finish time come first */
function todayLive(x){
  const v=id=>x.st[id]?.state,bat=num(v("batt")),range=num(v("range")),fuel=num(v("fuel")),fuelRange=num(v("fuelRange")),amps=Math.max(num(v("ac"))||0,num(v("dc"))||0);
  const unit=id=>x.st[id]?.attributes?.unit_of_measurement||"km"; /* shownStates: the ranges are in the unit of the odometer */
  const live=x.live,charging=amps>CHG_A||!!live,f=(n,d=0)=>todayNum(x,n,d);
  const metric=(label,value,unit,extra)=>'<div class="en-m"><small>'+esc(label)+'</small><b>'+value+(unit?'<i>'+esc(unit)+'</i>':'')+'</b>'+(extra?'<em>'+esc(extra)+'</em>':'')+'</div>';
  const known=n=>Number.isFinite(n),pct=n=>known(n)?esc(f(n))+"%":"–";
  const mm=/^(\d+):(\d{2})/.exec(String(x.left||"")),mins=mm?Number(mm[1])*60+Number(mm[2]):0;
  const dc=live&&typeof live.dc==="boolean"?live.dc:(num(v("dc"))||0)>CHG_A,kind=dc?"DC":"AC";
  let h='<section class="en-now td-live'+(charging?" chg":"")+'" aria-label="'+esc(T("Vehicle status"))+'">';
  if(charging){
    const goal=x.end||null,eta=goal?goal.at:mins>0&&known(bat)&&bat<100?x.now+mins*6e4:null,from=live&&known(live.from)?Math.min(live.from,bat):null,target=x.target?.pct;
    h+='<div class="en-st"><span class="s">'+ico("bolt")+esc(T("Charging"))+'</span><small>'+esc([kind,amps>0?f(amps)+" A":""].filter(Boolean).join(" · "))+'</small></div>'
      +'<div class="td-chg"><b>'+pct(bat)+'</b><span>'+(eta?'<strong>'+esc(goal?T("{0}% at ~{1}",goal.pct,x.fmt.hm(eta)):T("Full at {0}",x.fmt.hm(eta)))+'</strong><small>'+esc(T("{0} left",todayLeft(goal?goal.minutes:mins)))+'</small>':'<small>'+esc(T("Finish time not reported yet"))+'</small>')+'</span></div>'
      +(known(bat)?'<div class="td-bar" role="img" aria-label="'+esc(T("Battery")+" "+f(bat)+"%")+'"><i style="width:'+Math.max(0,Math.min(100,bat))+'%"></i>'+(from!==null?'<u style="width:'+Math.max(0,Math.min(100,from))+'%"></u>':'')+(target>0&&target<100?'<em style="left:'+target+'%"></em>':'')+'</div>':'')
      +(live||(!goal&&x.target?.text)?'<p class="td-note">'+[live&&known(live.from)?esc(T("From {0}% at {1}",f(live.from),x.fmt.hm(live.s))):"",live?.kwh>0?'<i class="ok">+'+esc(f(live.kwh,1))+' kWh</i>':"",!goal&&x.target?.text?esc(x.target.text):""].filter(Boolean).join(" · ")+'</p>':'');
  }else h+='<div class="en-st"><span class="s">'+(v("pow")==="on"?ico("engine")+esc(T("Vehicle on")):ico("info")+esc(T("Now")))+'</span></div>';
  const U=x.U||KM_UNITS,days=x.usual>0&&known(range)&&range>0?range/x.usual:null;
  h+='<div class="en-metrics">'+(charging?"":metric(T("Battery"),pct(bat)))+(x.hasFuel?metric(T("Petrol"),pct(fuel)):"")
    +metric(x.hasFuel?T("Electric range"):T("Range"),known(range)?esc(f(range)):"–",unit("range"))
    +(x.hasFuel&&known(fuelRange)?metric(T("Fuel range"),esc(f(fuelRange)),unit("fuelRange")):"")+'</div>';
  if(days!==null)h+='<p class="td-days" title="'+esc(U.t("Your average distance per day over the last four weeks: {0} km",f(x.usual)))+'">'+ico("battery")+'<span>'+esc(days<1?T("≈ less than a day of your usual driving on battery"):T(days<1.5?"≈ {0} day of your usual driving on battery":"≈ {0} days of your usual driving on battery",f(days<10?Math.floor(days*2)/2:Math.floor(days),days<10&&Math.floor(days*2)%2?1:0)))+'</span></p>';
  const last=x.last;
  if(!charging&&last){const ok=known(last.from)&&known(last.to),kwh=Number.isFinite(last.kwh)&&last.kwh>0;
    h+='<div class="en-last"><b>'+esc(T("Last charge"))+'</b><span>'+esc(todayDay(x,last.s)+" · "+x.fmt.hm(last.s)+"–"+x.fmt.hm(last.e))+'</span><span>'+(ok?esc(f(last.from)+"% → "+f(last.to)+"%"):"")+(ok&&kwh?" · ":"")+(kwh?'<i class="ok">'+esc(f(last.kwh,1))+' kWh</i>':"")+'</span></div>';}
  return h+'</section>';
}
/* what still has no price in the last 30 days: a charge takes one of the user's own charging profiles with one tap, or its
   cost; a refuelling takes its cost. Only administrators can change prices, everyone else reads the count. */
function todayPrices(x){
  const items=x.unpriced;if(!items?.length)return "";
  const f=(n,d=0)=>todayNum(x,n,d),shown=items.slice(0,TODAY_PRICE_ROWS);
  const row=item=>{
    const g=item.row,charge=item.kind==="charge",energy=charge?(Number.isFinite(g.pricing?.energy)?g.pricing.energy:g.kwh):g.litres;
    const what=[energy>0?"≈ "+f(energy,1)+(charge?" kWh":" L"):"",charge&&g.assignment?.profile?profileName(g.assignment.profile):""].filter(Boolean).join(" · ");
    const chips=!x.admin?"":'<div class="td-chips">'
      +(charge&&!g.assignment?.profile?.id?(x.profiles||[]).filter(p=>p.free||cn(p.price)!==null).slice(0,4).map(p=>'<button type="button" class="td-chip" data-td-assign="'+esc(p.id)+'" data-id="'+esc(g.id)+'">'+esc(profileName(p))+(p.free&&profileName(p)===T("Free")?'':'<small>'+esc(p.free?T("Free"):x.rate(p.price))+'</small>')+'</button>').join(""):"")
      +'<button type="button" class="td-chip own" data-td-price="'+(charge?"charge":"refuel")+'" data-id="'+esc(charge?String(g.s):g.id)+'" data-t="'+esc(String(item.t))+'">'+ico("pen")+esc(T("Enter cost"))+'</button></div>';
    return '<li class="td-item'+(charge?"":" fuel")+'"><div class="td-it"><i aria-hidden="true">'+ico(charge?"bolt":"fuel")+'</i><span><b>'+esc(charge?T("Charging"):T("Refuelling"))+'</b><small>'+esc(todayDay(x,item.t)+" · "+x.fmt.hm(item.t)+(what?" · "+what:""))+'</small></span></div>'+chips+'</li>';
  };
  return '<section class="en-card td-price"><div class="en-card-hd">'+ico("alert")+'<h3>'+esc(T("Without a price"))+'</h3><span class="td-n">'+esc(String(items.length))+'</span></div><ul>'+shown.map(row).join("")+'</ul>'
    +(items.length>shown.length?'<button type="button" class="td-more" data-td-go="costs" data-td-period="d30">'+esc(T("Show {0} more in Costs",items.length-shown.length))+ico("chevr")+'</button>':"")+'<p class="td-say" role="status" hidden></p></section>';
}
/* this month so far, exactly as the Costs tab shows it */
function todayCost(x){
  const head='<div class="en-card-hd"><i class="td-cur" aria-hidden="true">'+esc(x.symbol||"")+'</i><h3>'+esc(T("This month"))+'</h3>',open='<button type="button" class="td-go" data-td-go="costs">'+esc(T("Costs"))+ico("chevr")+'</button></div>';
  if(x.expenses===undefined)return '<section class="en-card td-cost" aria-busy="true">'+head+open+'<div class="td-wait"></div></section>';
  if(x.expenses===null)return '<section class="en-card td-cost">'+head+open+'<p class="hint">'+esc(T("Costs could not be loaded."))+'</p></section>';
  const U=x.U||KM_UNITS,s=costTotals({expenses:x.expenses,fuel:null},0,U),near=s.estimated?"≈ ":"",fuel=x.hasFuel&&!!x.expenses.fuel;
  const part=(cls,label,value)=>'<span class="'+cls+'">'+esc(label)+'<em>'+(value!==null?esc(value):"—")+'</em></span>';
  return '<section class="en-card td-cost">'+head+open+'<div class="cct-sum"><div><b>'+(s.free?esc(T("Free")):s.total!==null?esc(near+x.money(s.total)):"—")+'</b>'
    +(s.perKm!==null?'<small class="cct-km">'+esc((s.free?"":near+x.money(s.perKm)+" / "+U.d+" · ")+todayNum(x,s.km)+" "+U.d)+'</small>':'')+'</div>'+(s.missing?'<span class="cct-pend">'+esc(T("{0} unpriced",s.missing))+'</span>':'')+'</div>'
    +(s.total===null&&!s.missing&&x.expenses.total?.state==="none"?'<p class="hint">'+esc(T("No costs recorded this month."))+'</p>':'')
    +(fuel&&s.total>0&&s.el!==null&&s.fuel!==null?'<div class="cct-split" aria-hidden="true"><i class="e" style="width:'+Math.round(s.el/s.total*100)+'%"></i><i class="f" style="width:'+(100-Math.round(s.el/s.total*100))+'%"></i></div>':'')
    +(fuel?'<div class="cct-lg">'+part("e",T("Electricity"),s.el!==null?near+x.money(s.el):null)+part("f",T("Fuel"),s.fuel!==null?x.money(s.fuel):null)+'</div>':'')+'</section>';
}
/* the last seven days: the kilometres of each day, with a petrol mark on the days that used petrol */
function todayWeek(x){
  const head='<div class="en-card-hd">'+ico("pulse")+'<h3>'+esc(T("Last 7 days"))+'</h3><button type="button" class="td-go" data-td-go="energy">'+esc(T("History"))+ico("chevr")+'</button></div>';
  if(x.days===undefined)return '<section class="en-card td-week" aria-busy="true">'+head+'<div class="td-wait tall"></div></section>';
  if(x.days===null)return '<section class="en-card td-week">'+head+'<p class="hint">'+esc(T("Couldn't load history from Home Assistant."))+'</p></section>';
  const U=x.U||KM_UNITS,f=(n,d=0)=>todayNum(x,n,d),max=Math.max(...x.days.map(d=>d.km||0)),sum=x.days.reduce((a,d)=>a+(d.km>0?d.km:0),0),petrol=x.hasFuel&&x.days.some(d=>d.fuel>0),km=n=>n>0&&n<1?"<1":f(n);
  if(!(max>0))return '<section class="en-card td-week">'+head+'<p class="hint">'+esc(T("No drives in the last 7 days."))+'</p></section>';
  const bars=x.days.map((d,i)=>{const today=i===x.days.length-1,said=[todayDay(x,d.t),km(d.km||0)+" "+U.d,x.hasFuel&&d.fuel>0?T("Petrol used"):""].filter(Boolean).join(" · ");
    return '<li'+(today?' class="now"':'')+' title="'+esc(said)+'" aria-label="'+esc(said)+'"><b>'+(d.km>0?esc(km(d.km)):"")+'</b><i style="height:'+(d.km>0?Math.max(4,Math.round(d.km/max*100)):0)+'%"></i><small>'+esc(today?T("Today"):x.fmt.weekdayShort?.(d.t)||x.fmt.dm(d.t))+'</small>'+(petrol?'<u'+(d.fuel>0?' class="on"':'')+'></u>':'')+'</li>';}).join("");
  return '<section class="en-card td-week">'+head+'<p class="td-sum"><b>'+esc(f(sum))+' <i>'+U.d+'</i></b><small>'+esc(U.t("≈ {0} km per day",f(sum/x.days.length)))+'</small></p><ul class="td-bars">'+bars+'</ul>'+(petrol?'<p class="td-key"><u class="on"></u>'+esc(T("Petrol used that day"))+'</p>':'')+'</section>';
}
function renderToday(x){
  return '<div class="tdy"><div data-td="live">'+todayLive(x)+'</div><div data-td="price">'+todayPrices(x)+'</div><div class="td-two"><div data-td="cost">'+todayCost(x)+'</div><div data-td="week">'+todayWeek(x)+'</div></div>'
    +(x.hasFuel&&x.admin?'<button type="button" class="cc-button td-add" data-td-add>'+ico("plus")+esc(T("Add refuelling"))+'</button>':"")+'</div>';
}
/* draw again only the blocks that changed, so the focus and an open tooltip elsewhere stay */
function paintToday(body,x){
  const box=body?.querySelector(".tdy");if(!box){if(body)body.innerHTML=renderToday(x);return;}
  for(const [key,draw]of [["live",todayLive],["price",todayPrices],["cost",todayCost],["week",todayWeek]]){
    const slot=box.querySelector('[data-td="'+key+'"]'),html=draw(x);if(slot&&slot._tdHtml!==html){slot._tdHtml=html;slot.innerHTML=html;}
  }
}
EN.today={usualKm:todayUsualKm,live:todayLive,prices:todayPrices,cost:todayCost,week:todayWeek,render:renderToday}; /* for tests */
