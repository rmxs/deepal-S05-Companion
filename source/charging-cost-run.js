      if(costView&&hass.companionRequest){
        await costs.load();
        /* one month for charging and refuelling; the month lives in the fuel view state so a refuelling saved in another month follows it */
        const FU=window.__DEEPAL_COMPANION_FUEL,F=K.haFmt(hass),view=FU?.view(card),monthOf=t=>FU?FU.monthStart(F,t):new Date(new Date(t).getFullYear(),new Date(t).getMonth(),1).getTime();
        const month=view?.month&&view.month<=real?view.month:monthOf(real),next=monthOf(month+32*86400000),prev=monthOf(month-86400000);
        const [available,fuel]=await Promise.all([EN.loadChargingSessions(card),FU?.loadMonth?FU.loadMonth(card,month,next):null]);
        if(my!==reqId||stop||!d.isConnected)return; /* a detached sheet sends no odometer request */
        const charges=available.rows;
        /* the month's distance from the odometer (same history source as the Energy tab); a failed or missing read just hides the cost per km */
        let monthKm=null;
        if(st[id.odo]){try{const od=numSeries(rowsOf((await hass.callWS({type:"history/history_during_period",start_time:new Date(month).toISOString(),end_time:new Date(Math.min(next,real)).toISOString(),entity_ids:[id.odo],include_start_time_state:true,significant_changes_only:false,minimal_response:true,no_attributes:true}))?.[id.odo]));
          if(od.length>1){const d=at(od,Math.min(next,real))-at(od,month);if(Number.isFinite(d)&&d>=0)monthKm=d;}}catch(_){monthKm=null;}
          if(my!==reqId||stop)return;}
        const m={chg:charges,days:[],t0:charges.length?charges[0].s:real,now:real};
        const ctx={cap,lang:hass.locale?.language||hass.language||"en",fmt:F,now:real,currency:hass.config?.currency};
        const tl={month,next,prev,now:real,fuel,km:monthKm,fm:fuel&&!fuel.error?FU.fmt(hass,fuel.currency):null,money:v=>costs.money(v),canEdit:hass.user?.is_admin!==false,css:FU?.css||"",
          name:g=>{const r=costs.record(g)||g.assignment;return r?.profile?profileName(r.profile):"";}};
        m.costTimeline={paint:()=>{const top=body()?.querySelector('.cct-top');if(top)top.innerHTML=costTimelineTop(m.chg,tl,ctx);}};
        costs.archiveOnly=true;
        body().innerHTML=renderCostTimeline(charges,tl,ctx);
        if(available.warning){const note=document.createElement("p");note.className="cc-info";note.textContent=available.warning;body().prepend(note);}
        if(fuel&&!fuel.error){ /* plug-in hybrid: one "This month" list, the charges mixed with the refuellings (their editors stay the fuel module's) */
          await FU.mountHistory(body(),card,{data:fuel,host:body().querySelector('.cct-fuel'),merge:{title:T("This month"),rows:costTimelineCharges(charges,tl,ctx),note:costTimelineCount},reload:()=>run(false,true)});
          if(my!==reqId||stop)return;
        }
        costs.decorate(m,ctx);
        return;
      }
      costs.archiveOnly=false;
