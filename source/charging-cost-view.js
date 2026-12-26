/* The costs tab, one timeline: the period it shares with History (week, month or a custom range), one period total split
   Electricity · Fuel, one chart of the cost per bucket (charging and refuelling columns together) and one list of the
   period's charges and refuellings. Every row opens its editor in place, and so do the charging profiles.
   Every amount is the backend's. The total, its electricity and fuel parts, the unpriced count and the cost per km are
   expenses_get (tl.expenses), never added up here; without that answer they stay unknown. The columns of the chart place
   each session's pricing.cost and each refuelling in its bucket. A missing price is never 0. Fuel appears only when the
   backend reports refuelling data (a plug-in hybrid); an electric car sees electricity alone.

   The window is [start, end): one calendar month, or the range the shared calendar resolved. The chart resolution follows
   the length of the window (parts of a day, days, weeks or months), so a year never draws more than 62 columns, and every
   total is the same arithmetic whatever the columns are. */
/* the window of a timeline: an explicit start/end, else the month the older callers pass */
function costBounds(tl){
  const s=Number.isFinite(tl.start)?tl.start:tl.month,e=Number.isFinite(tl.end)?tl.end:tl.next;
  return {s:Number.isFinite(s)?s:0,e:Number.isFinite(e)?e:0};
}
/* the column length for a window: up to 2 days in six-hour parts, up to 2 weeks in days, up to about 4 months in weeks,
   and months for a longer window; never more than 62 columns */
function costUnit(s,e){
  const days=Math.max(1,(e-s)/864e5);
  return days<=2?"hour":days<=14?"day":days<=120?"week":"month";
}
function costSteps(s,e,unit,ctx){
  const F=ctx.fmt,day=(t,n)=>{if(F?.dayStart)return F.dayStart(t,n);const d=new Date(t),x=new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);return x.getTime();};
  const monthStart=t=>{if(F?.timeZone){const n=Number(new Intl.DateTimeFormat("en-CA",{day:"numeric",timeZone:F.timeZone}).format(new Date(t)));return day(t,-(n-1));}const d=new Date(t);return new Date(d.getFullYear(),d.getMonth(),1).getTime();};
  const next=at=>unit==="hour"?at+6*36e5:unit==="day"?day(at,1):unit==="week"?day(at,7):monthStart(monthStart(at)+32*864e5);
  const out=[];let at=unit==="month"?monthStart(s):day(s,0);
  while(at<e&&out.length<62){const n=next(at);out.push({t:at,end:Math.min(n,e),next:n,el:0,fu:0,miss:0,elN:0,fuN:0,elFree:0,est:false});at=n;}
  return out;
}
/* the chart's buckets with their confirmed electricity and fuel and their unpriced counts; `waiting` counts the charges only
   Home Assistant's recorder knows, which the backend has not archived and so cannot have in its totals yet */
function costTimelineData(charges,tl,ctx){
  const {s,e}=costBounds(tl),unit=costUnit(s,e),steps=costSteps(s,e,unit,ctx);
  const at=t=>{for(let i=steps.length-1;i>=0;i--)if(t>=steps[i].t)return steps[i];return null;};
  const r={steps,unit,waiting:0,kwhEach:true};
  const cur=c=>String(c||"").toUpperCase(),home=cur(ctx.currency); /* a refuelling saved in another currency is never drawn in this currency's bars */
  for(const g of charges){
    if(g.live||!(g.s>=s&&g.s<e))continue;
    const step=at(g.s),cost=g.pricing?.cost;
    if(g.origin==="recorder"&&!g.pricing)r.waiting++;
    if(!Number.isFinite(g.pricing?.energy))r.kwhEach=false;
    if(!step)continue;
    if(Number.isFinite(cost)){step.el+=cost;step.elN++;if(g.pricing.free===true)step.elFree++;if(g.pricing.cost_estimated)step.est=true;}
    else step.miss++;
  }
  for(const row of tl.fuel?.rows||[]){const other=!!(home&&cur(row.currency)&&cur(row.currency)!==home),step=at(row.t);if(!step||other)continue;if(Number.isFinite(row.total)){step.fu+=row.total;step.fuN++;}else step.miss++;}
  return r;
}
/* What the backend says about the window, ready to word: an unknown or mixed-currency total is null, never 0. */
/* On a car that counts miles the cost per mile is the backend's own figure (cost_per_mi); its distance, kept in km, is only written in miles. */
function costTotals(tl,waiting,U=KM_UNITS){
  const x=tl.expenses,total=x?.total,el=x?.electricity,failed=!!tl.fuel?.error,per=U.miles?total?.cost_per_mi:total?.cost_per_km,ok=!!total&&!failed;
  return {failed,
    total:ok&&Number.isFinite(total.amount)&&!["none","unknown"].includes(total.state)?total.amount:null,
    el:el&&el.paid_sessions+el.free_sessions>0?el.cost:null,
    fuel:ok&&!total.mixed&&Number.isFinite(x.fuel?.cost)?x.fuel.cost:null,
    missing:(total?.unknown||0)+waiting,estimated:!!el?.cost_estimated,
    perKm:ok&&!waiting&&Number.isFinite(per)?per:null,km:Number.isFinite(total?.distance_km)?total.distance_km*U.k:total?.distance_km,
    /* every session is confirmed free and there is no other money: no chart to draw, one compact summary instead */
    free:ok&&total.state==="free"&&!waiting,sessions:el?.sessions||0,kwh:el?.energy||0};
}
/* the part that depends on the charging prices: repainted alone after a profile save (the refuelling list keeps its editors) */
function costTimelineTop(charges,tl,ctx){
  const s=costTimelineData(charges,tl,ctx),U=ctx.U||KM_UNITS,x=costTotals(tl,s.waiting,U),fuelFailed=x.failed,fuelOn=!!tl.fuel&&!fuelFailed,fm=tl.fm,money=tl.money,near=x.estimated?"≈ ":"";
  const perKm=x.perKm===null?"":'<small class="cct-km">'+esc(near+money(x.perKm)+" / "+U.d+" · "+new Intl.NumberFormat(ctx.fmt?.numberLocale||ctx.lang||"en",{maximumFractionDigits:0}).format(x.km)+" "+U.d)+'</small>';
  let html='<div class="cct-side"><div class="cct-sum"><div><small>'+esc(T("Total cost"))+'</small><b>'+(x.total!==null?near+esc(money(x.total)):"—")+'</b>'+perKm+'</div>'+(fuelFailed?'<span class="cct-pend">'+esc(T("Fuel costs could not be loaded."))+'</span>':x.missing?'<span class="cct-pend">'+esc(T("{0} unpriced",x.missing))+'</span>':"")+'</div>';
  if(fuelOn&&x.total>0){const e=Math.round((x.el||0)/x.total*1000)/10;html+='<div class="cct-split" aria-hidden="true"><i class="e" style="width:'+e+'%"></i><i class="f" style="width:'+(100-e)+'%"></i></div>';}
  html+='<div class="cct-lg"><span class="e">'+esc(T("Electricity"))+'<em>'+(x.el!==null?near+esc(money(x.el)):"—")+'</em></span>'+(fuelOn?'<span class="f">'+esc(T("Fuel"))+'<em>'+(x.fuel!==null?esc(fm.money(x.fuel)):"—")+'</em></span>':"")+'</div>';
  const steps=s.steps,max=Math.max(0,...steps.map(w=>w.el+w.fu));
  if(x.free){
    const kwh=new Intl.NumberFormat(ctx.fmt?.numberLocale||ctx.lang||"en",{minimumFractionDigits:1,maximumFractionDigits:1});
    return html+'</div><section class="cct-chart cct-free" aria-label="'+esc(T("Free charging"))+'"><div class="cct-chart-hd">'+esc(T("Free charging"))+'</div><dl class="cct-free-list">'
      +'<div><dt>'+esc(T("Charging sessions"))+'</dt><dd>'+esc(String(x.sessions))+'</dd></div>'
      +'<div><dt>'+esc(T("Energy"))+'</dt><dd>'+esc((s.kwhEach?"":"≈ ")+kwh.format(x.kwh)+" kWh")+'</dd></div>'
      +'<div><dt>'+esc(T("Total cost"))+'</dt><dd>'+esc(money(0))+'</dd></div></dl>'
      +'<p class="cct-free-note">'+esc(T("Every charging session in this period is free."))+'</p></section>';
  }
  if(!max&&!steps.some(w=>w.miss))return html+'<p class="cc-hint cct-empty">'+esc(tl.mode==="custom"?T("No costs recorded in this period."):tl.mode==="month"?T("No costs recorded this month."):T("No costs recorded in this period."))+'</p></div>';
  /* one wide column per bucket: electricity below, fuel stacked on top, the bucket total above; a bucket with only unpriced
     items says "—", never 0; a priced part is never thinner than 3 units */
  const n=Math.max(1,steps.length),L=8,R=332,B=140,slot=(R-L)/n,w=Math.min(56,slot*.62),scale=max?104/max:0;
  const label=T(s.unit==="hour"?"Cost per hour":s.unit==="day"?"Cost per day":s.unit==="week"?"Cost per week":"Cost per month");
  const tall=v=>v>0?Math.max(3,v*scale):0,tz=ctx.fmt?.timeZone,dm=t=>ctx.fmt?.dm?ctx.fmt.dm(t):"";
  const range=(a,b)=>{const f=ctx.fmt;if(f?.dm){const x=f.dm(a),y=f.dm(b-1);if(x&&y)return a===b||x===y?x:x+"–"+y;}try{return new Intl.DateTimeFormat(ctx.lang||"en",{day:"numeric",month:"short",...(tz?{timeZone:tz}:{})}).formatRange(new Date(a),new Date(b-1));}catch(_){return a===b?dm(a):dm(a)+"–"+dm(b);}};
  const day=t=>ctx.fmt?.dayNumeric?.(t)||"";
  const hour=t=>ctx.fmt?.hm?.(t)||"";
  const month=t=>ctx.fmt?.monthShort?.(t)||"";
  const title=k=>s.unit==="hour"?hour(k.t)+"–"+hour(k.end):s.unit==="day"?day(k.t):s.unit==="week"?range(k.t,k.end):month(k.t);
  const axis=k=>s.unit==="hour"?hour(k.t):s.unit==="day"||s.unit==="week"?day(k.t):month(k.t);
  const tip=k=>[title(k),T("Electricity")+" "+(k.elN?(k.elFree===k.elN?T("Free"):(k.est?"≈ ":"")+money(k.el)):"—"),fuelOn?T("Fuel")+" "+(k.fuN?fm.money(k.fu):"—"):"",k.miss?T("{0} unpriced",k.miss):""].filter(Boolean).join(" · ");
  const head=k=>k.elN+k.fuN?(k.elFree===k.elN&&!k.fuN?T("Free"):(k.est?"≈ ":"")+money(k.el+k.fu)):k.miss?"—":"";
  const bars=steps.map((k,i)=>{
    const x=L+i*slot+(slot-w)/2,cx=(x+w/2).toFixed(1),he=tall(k.el),hf=tall(k.fu),text=head(k),t=tip(k);
    return '<g class="cct-wk" data-cct-week="'+i+'" data-tip="'+esc(t)+'" tabindex="0" role="button" aria-label="'+esc(t)+'"><rect class="hit" x="'+(L+i*slot).toFixed(1)+'" y="0" width="'+slot.toFixed(1)+'" height="'+(B+22)+'" rx="8" fill="transparent"/>'
      +(he>0?'<rect class="e" x="'+x.toFixed(1)+'" y="'+(B-he).toFixed(1)+'" width="'+w.toFixed(1)+'" height="'+he.toFixed(1)+'" rx="3"/>':"")
      +(hf>0?'<rect class="f" x="'+x.toFixed(1)+'" y="'+(B-he-hf).toFixed(1)+'" width="'+w.toFixed(1)+'" height="'+hf.toFixed(1)+'" rx="3"/>':"")
      +(text?'<text class="tv" x="'+cx+'" y="'+Math.max(10,B-he-hf-6).toFixed(1)+'" text-anchor="middle" font-size="9">'+esc(text)+'</text>':"")
      +(k.miss?'<circle cx="'+cx+'" cy="'+(B+5)+'" r="2"/>':"")
      +'<text x="'+cx+'" y="'+(B+18)+'" text-anchor="middle" fill="currentColor" font-size="9">'+esc(axis(k))+'</text><title>'+esc(t)+'</title></g>';
  }).join("");
  return html+'</div><section class="cct-chart"><div class="cct-chart-hd">'+esc(T("Expense breakdown"))+'</div><svg viewBox="0 0 340 '+(B+24)+'" role="group" aria-label="'+esc(label)+'"><line x1="'+L+'" y1="'+B+'" x2="'+R+'" y2="'+B+'" stroke="currentColor" opacity=".2"/>'+bars+'</svg><p class="cct-tip" role="status" hidden></p></section>';
}
/* the period's charges as rows in the refuelling row layout (.fh-row), mixed with the refuellings by date, newest first.
   The cost is the backend's pricing.cost: Free only for a confirmed 0, Not priced when it is missing; never computed here. */
function costTimelineCharges(charges,tl,ctx){
  const {s,e}=costBounds(tl),F=ctx.fmt,money=tl.money,kwh=new Intl.NumberFormat(ctx.fmt?.numberLocale||ctx.lang||"en",{minimumFractionDigits:1,maximumFractionDigits:1});
  return charges.filter(g=>!g.live&&g.s>=s&&g.s<e).map(g=>{
    const p=g.pricing||{},energy=Number.isFinite(p.energy)?p.energy:Number.isFinite(g.kwh)&&g.kwh>0?g.kwh:null,name=tl.name?.(g)||"";
    const when=(F?.dm?F.dm(g.s):"")+" · "+(F?.hm?F.hm(g.s).replace(/ /g,"\u00a0"):""),batteryOnly=!Number.isFinite(p.energy)&&energy!==null,sub=[energy!==null?(batteryOnly?T("{0} kWh added to battery (estimated)",kwh.format(energy)):(p.estimated===false?"":"≈ ")+kwh.format(energy)+" kWh"):"",name].filter(Boolean).join(" · ")||T("Charging");
    const cost=Number.isFinite(p.cost)?p.cost:null,free=p.free===true,waiting=cost===null&&g.origin==="recorder"&&!g.pricing,missingText=waiting?T("Waiting to be archived"):T("Not priced"),tag=(text,free)=>'<span class="fh-mk cct-tag'+(free?' free':cost===null&&!waiting?' miss':'')+'">'+esc(text)+'</span>';
    const value=cost===null?tag(missingText):free?tag(T("Free"),true):'<b>'+(p.cost_estimated?"≈ ":"")+esc(money(cost))+'</b>';
    const said=[when,sub,cost===null?missingText:free?T("Free"):money(cost)].join(", ");
    const open=tl.canEdit?'<button type="button" class="fh-ed" data-cc="session" data-start="'+esc(String(g.s))+'" aria-label="'+esc(T("Edit the price of {0}",when))+'" title="'+esc(T("Edit charging session"))+'">'+ico("pen")+'</button>':'<span></span>';
    return {t:g.s,id:String(g.s),html:'<div class="fh-row cct-c'+(tl.canEdit?" can":"")+'" role="listitem" data-charge="'+esc(String(g.s))+'"'+(tl.canEdit?'':' tabindex="0"')+' aria-label="'+esc(said)+'"><span class="fh-ic">'+ico("bolt")+'</span><div class="fh-m"><b>'+esc(when)+'</b><small>'+esc(sub)+'</small></div><div class="fh-v">'+value+'</div>'+open+'</div>'};
  });
}
function costTimelineCount(n){return n===1?T("1 entry"):T("{0} entries",n);}
/* an electric car (no refuelling data): the list holds the charges alone, in the same row layout */
function costTimelineList(items,tl){
  if(!items.length)return "";
  const rows=items.slice().sort((a,b)=>b.t-a.t);
  return (tl.css?'<style>'+tl.css+'</style>':"")+'<section class="fh-fuel cct-list" aria-label="'+esc(T("Transactions"))+'"><div class="fh-hd"><b>'+esc(T("Transactions"))+'</b><small>'+esc(costTimelineCount(rows.length))+'</small></div><div class="fh-list" role="list">'+rows.map(r=>r.html).join("")+'</div></section>';
}
/* the shared period selector (paintNav in energy.js), the totals with their chart, the list, then the charging profiles */
function renderCostTimeline(charges,tl,ctx){
  return '<div class="cct"><section class="en-card en-period cct-period"><div class="en-nav"></div></section>'
    +'<div class="cct-top">'+costTimelineTop(charges,tl,ctx)+'</div><div class="cct-fuel">'+(tl.fuel&&!tl.fuel.error?"":costTimelineList(costTimelineCharges(charges,tl,ctx),tl))+'</div>'
    +(tl.canEdit?'<div class="cct-acts"><button type="button" class="cc-button" data-cc="profiles">'+ico("plug")+esc(T("Charging profiles & tariffs"))+'</button></div>':"")+'</div>';
}
EN.costTimelineTop=costTimelineTop;EN.costTimelineCharges=costTimelineCharges;EN.renderCostTimeline=renderCostTimeline; /* for tests */
EN.costBounds=costBounds;EN.costUnit=costUnit;EN.costSteps=costSteps;EN.costTimelineData=costTimelineData;
