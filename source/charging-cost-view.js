/* The costs tab, one timeline: a month navigator, one month total split Electricity · Fuel, one chart of cost per week
   (charging and refuelling columns together) and one "This month" list of charges and refuellings. Charging profiles stay on the Energy tab.
   Every amount is the backend's: a session's pricing.cost and the refuel_list rows and summary. A missing price is counted
   as unpriced and never as 0; the month total only adds those confirmed amounts. Fuel appears only when the backend
   reports refuelling data (a plug-in hybrid); an electric car sees electricity alone. */
function costTimelineDays(charges,tl,ctx){
  const F=ctx.fmt,next=t=>F?.timeZone?F.dayStart(t,1):new Date(new Date(t).getFullYear(),new Date(t).getMonth(),new Date(t).getDate()+1).getTime();
  const days=[];for(let t=tl.month;Number.isFinite(t)&&t<tl.next&&days.length<32;t=next(t))days.push({t,el:0,fu:0,miss:0,elN:0,fuN:0,elFree:0});
  const at=t=>{for(let i=days.length-1;i>=0;i--)if(t>=days[i].t)return days[i];return null;};
  const s={days,el:0,elPriced:0,elFree:0,elMissing:0,estimated:false,fuel:null,fuelMissing:0,fuelCount:0,foreign:false};
  const cur=c=>String(c||"").toUpperCase(),home=cur(ctx.currency); /* a refuelling saved in another currency is never added to this currency's totals or bars */
  for(const g of charges){
    if(g.live||!(g.s>=tl.month&&g.s<tl.next))continue;
    const day=at(g.s),cost=g.pricing?.cost;
    if(Number.isFinite(cost)){s.el+=cost;s.elPriced++;if(g.pricing.free===true)s.elFree++;if(day){day.el+=cost;day.elN++;if(g.pricing.free===true)day.elFree++;}if(g.pricing.cost_estimated){s.estimated=true;if(day)day.est=true;}}
    else{s.elMissing++;if(day)day.miss++;}
  }
  if(tl.fuel){
    const sum=tl.fuel.summary||{};s.fuelCount=sum.count||0;s.fuelMissing=sum.unpriced_count||0;
    s.fuel=s.fuelCount&&Number.isFinite(sum.cost)?sum.cost:null;
    for(const row of tl.fuel.rows||[]){const other=!!(home&&cur(row.currency)&&cur(row.currency)!==home);if(other)s.foreign=true;const day=at(row.t);if(!day||other)continue;if(Number.isFinite(row.total)){day.fu+=row.total;day.fuN++;}else day.miss++;}
    if(s.foreign)s.fuel=null;
  }
  return s;
}
/* the part that depends on the charging prices: repainted alone after a profile save (the refuelling list keeps its editors) */
function costTimelineTop(charges,tl,ctx){
  const s=costTimelineDays(charges,tl,ctx),fuelFailed=!!tl.fuel?.error,fuelOn=!!tl.fuel&&!fuelFailed,fm=tl.fm,money=tl.money;
  const sameCurrency=!s.foreign; /* per refuelling: row.currency is the currency it was saved in (the list's currency is only today's HA currency) */
  const fuelKnown=fuelOn&&s.fuel!==null,known=s.elPriced>0||fuelKnown,missing=s.elMissing+s.fuelMissing;
  const total=known&&sameCurrency&&!fuelFailed?s.el+(fuelKnown?s.fuel:0):null; /* a failed fuel read: no total and no cost per km, never the electricity alone */
  /* cost per km: the month total above divided by the odometer distance of the month (shown only with a known, fully priced total and at least 1 km: with unpriced items it would be understated; never 0) */
  const km=tl.km,perKm=total!==null&&!missing&&Number.isFinite(km)&&km>=1?'<small class="cct-km">'+esc((s.estimated?"≈ ":"")+money(total/km)+" / km · "+new Intl.NumberFormat(ctx.lang||"en",{maximumFractionDigits:0}).format(km)+" km")+'</small>':"";
  let html='<div class="cct-sum"><div><small>'+esc(T("Total cost"))+'</small><b>'+(total!==null?(s.estimated?"≈ ":"")+esc(money(total)):"—")+'</b>'+perKm+'</div>'+(fuelFailed?'<span class="cct-pend">'+esc(T("Fuel costs could not be loaded."))+'</span>':missing?'<span class="cct-pend">'+esc(T("{0} unpriced",missing))+'</span>':"")+'</div>';
  if(fuelOn&&total>0&&s.el+(fuelKnown?s.fuel:0)>0){const e=Math.round(s.el/(s.el+(fuelKnown?s.fuel:0))*1000)/10;html+='<div class="cct-split" aria-hidden="true"><i class="e" style="width:'+e+'%"></i><i class="f" style="width:'+(100-e)+'%"></i></div>';}
  html+='<div class="cct-lg"><span class="e">'+esc(T("Electricity"))+'<em>'+(s.elPriced?(s.estimated?"≈ ":"")+esc(money(s.el)):"—")+'</em></span>'+(fuelOn?'<span class="f">'+esc(T("Fuel"))+'<em>'+(fuelKnown?esc(fm.money(s.fuel)):"—")+'</em></span>':"")+'</div>';
  const weeks=costTimelineWeeks(s.days),max=Math.max(0,...weeks.map(w=>w.el+w.fu));
  if(!max&&!weeks.some(w=>w.miss))return html+'<p class="cc-hint cct-empty">'+esc(T("No costs recorded this month."))+'</p>';
  /* one wide column per week of the month (1–7, 8–14, 15–21, 22–28, 29–end): electricity below, fuel stacked on top, the week's
     total above; a week with only unpriced items says "—", never 0; a priced part is never thinner than 3 units */
  const n=Math.max(1,weeks.length),L=8,R=332,B=140,slot=(R-L)/n,w=Math.min(56,slot*.62),scale=max?104/max:0,label=T("Cost per week");
  const tall=v=>v>0?Math.max(3,v*scale):0,tz=ctx.fmt?.timeZone,dm=t=>ctx.fmt?.dm?ctx.fmt.dm(t):"";
  const range=(a,b)=>{try{return new Intl.DateTimeFormat(ctx.lang||"en",{day:"numeric",month:"short",...(tz?{timeZone:tz}:{})}).formatRange(new Date(a),new Date(b));}catch(_){return a===b?dm(a):dm(a)+"–"+dm(b);}};
  const day=t=>{try{return new Intl.DateTimeFormat(ctx.lang||"en",{day:"numeric",...(tz?{timeZone:tz}:{})}).format(new Date(t));}catch(_){return "";}},axis=k=>k.t===k.end?day(k.t):day(k.t)+"–"+day(k.end); /* the month is in the navigator above */
  const tip=k=>[range(k.t,k.end),T("Electricity")+" "+(k.elN?(k.elFree===k.elN?T("Free"):(k.est?"≈ ":"")+money(k.el)):"—"),fuelOn?T("Fuel")+" "+(k.fuN?fm.money(k.fu):"—"):"",k.miss?T("{0} unpriced",k.miss):""].filter(Boolean).join(" · ");
  const head=k=>k.elN+k.fuN?(k.elFree===k.elN&&!k.fuN?T("Free"):(k.est?"≈ ":"")+money(k.el+k.fu)):k.miss?"—":"";
  const bars=weeks.map((k,i)=>{
    const x=L+i*slot+(slot-w)/2,cx=(x+w/2).toFixed(1),he=tall(k.el),hf=tall(k.fu),text=head(k),t=tip(k);
    return '<g class="cct-wk" data-cct-week="'+i+'" data-tip="'+esc(t)+'" tabindex="0" role="button" aria-label="'+esc(t)+'"><rect class="hit" x="'+(L+i*slot).toFixed(1)+'" y="0" width="'+slot.toFixed(1)+'" height="'+(B+22)+'" rx="8" fill="transparent"/>'
      +(he>0?'<rect class="e" x="'+x.toFixed(1)+'" y="'+(B-he).toFixed(1)+'" width="'+w.toFixed(1)+'" height="'+he.toFixed(1)+'" rx="3"/>':"")
      +(hf>0?'<rect class="f" x="'+x.toFixed(1)+'" y="'+(B-he-hf).toFixed(1)+'" width="'+w.toFixed(1)+'" height="'+hf.toFixed(1)+'" rx="3"/>':"")
      +(text?'<text class="tv" x="'+cx+'" y="'+Math.max(10,B-he-hf-6).toFixed(1)+'" text-anchor="middle" font-size="9">'+esc(text)+'</text>':"")
      +(k.miss?'<circle cx="'+cx+'" cy="'+(B+5)+'" r="2"/>':"")
      +'<text x="'+cx+'" y="'+(B+18)+'" text-anchor="middle" fill="currentColor" font-size="9">'+esc(axis(k))+'</text><title>'+esc(t)+'</title></g>';
  }).join("");
  return html+'<section class="cct-chart"><svg viewBox="0 0 340 '+(B+24)+'" role="group" aria-label="'+esc(label)+'"><line x1="'+L+'" y1="'+B+'" x2="'+R+'" y2="'+B+'" stroke="currentColor" opacity=".2"/>'+bars+'</svg><p class="cct-tip" role="status" hidden></p></section>';
}
/* the month's days in weeks of the month: 1–7, 8–14, 15–21, 22–28 and 29 to the end (no fifth week in a 28-day February) */
function costTimelineWeeks(days){
  const weeks=[];for(let i=0;i<days.length;i+=7){const part=days.slice(i,i+7),k={t:part[0].t,end:part[part.length-1].t,el:0,fu:0,miss:0,elN:0,fuN:0,elFree:0};for(const d of part){k.el+=d.el;k.fu+=d.fu;k.miss+=d.miss;k.elN+=d.elN;k.fuN+=d.fuN;k.elFree+=d.elFree;k.est=k.est||!!d.est;}weeks.push(k);}
  return weeks;
}
/* "This month": the month's charges as rows in the refuelling row layout (.fh-row), mixed with the refuellings by date, newest
   first. The cost is the backend's pricing.cost: Free only for a confirmed 0, Not priced when it is missing; never computed here. */
function costTimelineCharges(charges,tl,ctx){
  const F=ctx.fmt,money=tl.money,kwh=new Intl.NumberFormat(ctx.lang||"en",{minimumFractionDigits:1,maximumFractionDigits:1});
  return charges.filter(g=>!g.live&&g.s>=tl.month&&g.s<tl.next).map(g=>{
    const p=g.pricing||{},energy=Number.isFinite(p.energy)?p.energy:Number.isFinite(g.kwh)&&g.kwh>0?g.kwh:null,name=tl.name?.(g)||"";
    const when=(F?.dm?F.dm(g.s):"")+" · "+(F?.hm?F.hm(g.s):""),batteryOnly=!Number.isFinite(p.energy)&&energy!==null,sub=[energy!==null?(batteryOnly?T("{0} kWh added to battery (estimated)",kwh.format(energy)):(p.estimated===false?"":"≈ ")+kwh.format(energy)+" kWh"):"",name].filter(Boolean).join(" · ")||T("Charging");
    const cost=Number.isFinite(p.cost)?p.cost:null,free=p.free===true,waiting=cost===null&&g.origin==="recorder"&&!g.pricing,missingText=waiting?T("Waiting to be archived"):T("Not priced"),tag=(text,free)=>'<span class="fh-mk cct-tag'+(free?' free':'')+'">'+esc(text)+'</span>';
    const value=cost===null?tag(missingText):free?tag(T("Free"),true):'<b>'+(p.cost_estimated?"≈ ":"")+esc(money(cost))+'</b>';
    const said=[when,sub,cost===null?missingText:free?T("Free"):money(cost)].join(", ");
    return {t:g.s,html:'<div class="fh-row cct-c" role="listitem" data-charge="'+esc(String(g.s))+'" tabindex="0" aria-label="'+esc(said)+'"><span class="fh-ic">'+ico("bolt")+'</span><div class="fh-m"><b>'+esc(when)+'</b><small>'+esc(sub)+'</small></div><div class="fh-v">'+value+'</div><span></span></div>'};
  });
}
function costTimelineCount(n){return n===1?T("1 entry"):T("{0} entries",n);}
/* an electric car (no refuelling data): the list holds the charges alone, in the same row layout */
function costTimelineList(items,tl){
  if(!items.length)return "";
  const rows=items.slice().sort((a,b)=>b.t-a.t);
  return (tl.css?'<style>'+tl.css+'</style>':"")+'<section class="fh-fuel cct-list" aria-label="'+esc(T("This month"))+'"><div class="fh-hd"><b>'+esc(T("This month"))+'</b><small>'+esc(costTimelineCount(rows.length))+'</small></div><div class="fh-list" role="list">'+rows.map(r=>r.html).join("")+'</div></section>';
}
function renderCostTimeline(charges,tl,ctx){
  const label=new Intl.DateTimeFormat(ctx.lang,{month:"long",year:"numeric",...(ctx.fmt?.timeZone?{timeZone:ctx.fmt.timeZone}:{})}).format(new Date(tl.month+86400000));
  return '<div class="cct"><div class="cct-nav"><button type="button" class="btn" data-cct-month="'+tl.prev+'" aria-label="'+esc(T("Previous month"))+'">'+ico("chevl")+'</button><b>'+esc(label)+'</b><button type="button" class="btn" data-cct-month="'+tl.next+'" aria-label="'+esc(T("Next month"))+'"'+(tl.next>tl.now?" disabled":"")+'>'+ico("chevr")+'</button></div>'
    +'<div class="cct-top">'+costTimelineTop(charges,tl,ctx)+'</div><div class="cct-fuel">'+(tl.fuel&&!tl.fuel.error?"":costTimelineList(costTimelineCharges(charges,tl,ctx),tl))+'</div></div>';
}
EN.costTimelineTop=costTimelineTop;EN.costTimelineCharges=costTimelineCharges;EN.renderCostTimeline=renderCostTimeline; /* for tests */
