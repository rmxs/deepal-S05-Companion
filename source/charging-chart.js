function renderChargingChart(sessions,lang="en",now=Date.now(),options={}){
  const unit=EN.currencySymbol(options.currency,lang);
  const count=options.period===7?7:30,dateLabel=t=>options.fmt?.date?options.fmt.date(t):"—",shortDate=t=>options.fmt?.dm?options.fmt.dm(t):"—",heading="Charging · "+count+" days";
  
  if(!sessions.some(row=>!row.live&&row.s<=now))return '<section class="cc-charts cc-chart-empty"><div class="cc-chart-heading">'+esc(heading)+'</div><p class="cc-hint">'+esc(T("No completed charging sessions available for this chart yet."))+'</p></section>';
  const zone=options.fmt?.timeZone,days=[];let batteryOnly=false;
  for(let i=count-1;i>=0;i--){const t=energyDayStart(-i,zone,now);days.push({t,energy:0,cost:0,missing:0});}
  const inWindow=[];
  for(const row of sessions){
    if(row.live||row.s>now)continue;
    const t=energyDayStart(0,zone,row.s);const day=days.find(x=>x.t===t);if(day)inWindow.push({row,day});
  }
  /* one basis for the whole chart: the charger side only when the backend has it for every session shown, else the battery side for all of them (never a day that adds the two together); the note under the chart names the basis */
  const chargerBasis=inWindow.length>0&&inWindow.every(({row})=>Number.isFinite(row.pricing?.energy));
  batteryOnly=!chargerBasis;
  for(const {row,day} of inWindow){
    const energy=chargerBasis?row.pricing.energy:row.kwh;
    if(Number.isFinite(energy)&&energy>0)day.energy+=energy;
    if(Number.isFinite(row.pricing?.cost)){day.cost+=row.pricing.cost;if(row.pricing.cost_estimated)day.est=true;}else day.missing++;
  }
  const numLocale=options.fmt?.numberLocale||lang,fmt=new Intl.NumberFormat(numLocale,{maximumFractionDigits:2});
  const chart=(key,label,unit,color)=>{
    const max=Math.max(1,...days.map(d=>d[key])),bars=days.map((d,i)=>{
      const slot=300/count,gap=Math.min(2.5,Math.max(1,slot*.16)),height=d[key]>0?Math.max(3,d[key]/max*80):0,x=30+i*slot+gap/2,y=100-height; /* wide bars with a small gap; a value is never thinner than 3 units */
      return '<rect x="'+x+'" y="'+y+'" width="'+Math.max(3,slot-gap)+'" height="'+height+'" rx="2" fill="'+color+'"><title>'+esc(dateLabel(d.t)+': '+(key==="cost"&&d.est?"≈ ":"")+fmt.format(d[key])+' '+unit)+'</title></rect>'+(key==="cost"&&d.missing?'<circle cx="'+(x+(slot-gap)/2)+'" cy="108" r="2" fill="var(--energy-fuel)"><title>'+esc(T("Unpriced sessions"))+'</title></circle>':"");
    }).join("");
    return '<div class="cc-chart"><b>'+esc(label)+'</b><svg viewBox="0 0 340 133" role="img" tabindex="0" aria-label="'+esc(label)+'"><title>'+esc(label+' · '+count+" days")+'</title><line x1="27" y1="100" x2="331" y2="100" stroke="currentColor" opacity=".2"/><text x="27" y="14" fill="currentColor" font-size="9">'+esc(fmt.format(max)+' '+unit)+'</text>'+bars+'<text x="30" y="128" fill="currentColor" font-size="9">'+esc(shortDate(days[0].t))+'</text><text x="327" y="128" text-anchor="end" fill="currentColor" font-size="9">'+esc(shortDate(now))+'</text></svg></div>';
  };
  return '<section class="cc-charts" data-cc-series="'+esc(JSON.stringify(days))+'" data-cc-lang="'+esc(lang)+'" data-cc-unit="'+esc(unit)+'"><div class="cc-chart-heading">'+esc(heading)+'</div><div class="cc-chart-grid">'+chart("energy",T("Charged energy"),"kWh","var(--energy-charge)")+chart("cost",T("Charging cost"),unit,"var(--energy-charge)")+'</div><div class="cc-chart-tip" role="tooltip" hidden></div><small>'+esc(T("Energy may be estimated. Amber dots mark unpriced sessions; they are left out of the cost bars."))+(batteryOnly?' '+esc(T("When any session has no charger reading, every session counts the energy added to the battery (estimated).")):"")+'</small></section>';
}
EN.renderChargingChart=renderChargingChart;
EN.currencySymbol=(currency,lang="en")=>{try{const code=String(currency||"EUR").toUpperCase();return new Intl.NumberFormat(lang,{style:"currency",currency:code}).formatToParts(0).find(p=>p.type==="currency")?.value||code;}catch(_){return "EUR";}};
EN.bindChargingChart=(host,haFormat=null)=>{
  for(const root of host.querySelectorAll(".cc-charts")){
    if(!root.dataset.ccSeries)continue;
    if(root._ccBound)continue;root._ccBound=true;
    const days=JSON.parse(root.dataset.ccSeries),lang=root.dataset.ccLang||"en",numLocale=haFormat?.numberLocale||lang,format=new Intl.NumberFormat(numLocale,{maximumFractionDigits:2}),tip=root.querySelector(".cc-chart-tip");let index=days.length-1;
    const show=(svg,i)=>{index=Math.max(0,Math.min(days.length-1,i));const day=days[index];if(!day)return;
      tip.textContent=(haFormat?.date?haFormat.date(day.t):"—")+" · "+format.format(day.energy)+" kWh · "+(day.est?"≈ ":"")+format.format(day.cost)+" "+(root.dataset.ccUnit||"")+(day.missing?" · "+day.missing+" "+T("unpriced"):"");tip.hidden=false;
    };
    const point=event=>{const svg=event.target.closest(".cc-chart svg");if(!svg)return;const box=svg.getBoundingClientRect();show(svg,Math.floor(((event.clientX-box.left)/box.width*340-30)/(300/days.length)));};
    root.addEventListener("pointermove",point);root.addEventListener("pointerdown",point);
    root.addEventListener("pointerleave",()=>{tip.hidden=true;});
    root.addEventListener("focusin",event=>{if(event.target.matches("svg"))show(event.target,index);});
    root.addEventListener("focusout",()=>{tip.hidden=true;});
    root.addEventListener("keydown",event=>{if(event.target.matches("svg")&&["ArrowLeft","ArrowRight"].includes(event.key)){event.preventDefault();show(event.target,index+(event.key==="ArrowRight"?1:-1));}});
  }
};
