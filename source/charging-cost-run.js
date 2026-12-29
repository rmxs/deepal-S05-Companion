      if(todayView&&hass.companionRequest&&st[id.batt]){
        const F=K.haFmt(hass),lang=hass.locale?.language||hass.language||"en",fuelOn=card._hasFuel?card._hasFuel():cfg.powertrain!=="ev",hasFuel=fuelOn&&!!st[id.fuel];
        const old=costs.today,goal=window.__DEEPAL_COMPANION_UI?.chargeTarget?.(st[id.batt]?.state,true,st[id.left]?.state,cfg.charge_target),end=window.__DEEPAL_COMPANION_UI?.chargeEnd?.(st[id.batt]?.state,true,st[id.left]?.state,cfg.charge_target,real);
        /* the values of the last reading stay while the next one loads; the first time each block waits on its own */
        const x=costs.today={...(old||{}),fmt:F,U:unitsOf(hass,st[id.odo]),lang,now:real,hasFuel,admin:hass.user?.is_admin!==false,symbol:costs.unit(),money:v=>costs.money(v),rate:v=>costs.rate(v),profiles:costs.data.profiles,
          st:shownStates(hass,st,id),left:window.__DEEPAL_COMPANION_UI?.leftHm?.(st[id.left]?.state)??st[id.left]?.state,target:goal&&goal.goal<100?{pct:goal.goal,text:goal.reached?T("Target {0}% reached",goal.goal):T("Target {0}%",goal.goal)}:null,end:end?.pct<100?{pct:end.pct,minutes:end.minutes,at:end.eta.getTime()}:null};
        const mine=()=>my===reqId&&!stop&&d.isConnected&&todayView,paint=()=>{if(mine()){costs.today=x;paintToday(body(),x);}};
        paint();
        const iso=t=>new Date(t).toISOString(),month=monthOf(real),since=energyDayStart(1-TODAY_PRICE_DAYS,zone(),real),t28=energyDayStart(-TODAY_USUAL_DAYS,zone(),real);
        const FU=window.__DEEPAL_COMPANION_FUEL;
        const cost=hass.companionRequest("expenses_get",{start_time:iso(month),end_time:iso(real),distance:true}).then(r=>{x.expenses=r||null;},()=>{x.expenses=null;}).then(paint);
        const prices=Promise.all([
          hass.companionRequest("sessions",{start_time:iso(since),end_time:iso(real)}).catch(()=>null),
          hasFuel&&FU?FU.request(card,"refuel_list",{start_time:since/1000,end_time:real/1000}).catch(()=>null):null,
        ]).then(([answer,fuel])=>{
          const rows=Array.isArray(answer)?answer:Array.isArray(answer?.rows)?answer.rows:null;
          if(rows){const done=rows.filter(g=>!g.live).sort((a,b)=>b.s-a.s);x.live=rows.find(g=>g.live)||null;x.last=done[0]||null;
            x.unpriced=[...done.filter(g=>g.id&&!Number.isFinite(g.pricing?.cost)).map(row=>({kind:"charge",t:row.s,row})),...(fuel?.available?fuel.rows||[]:[]).filter(r=>r.total==null).map(row=>({kind:"refuel",t:row.t,row}))].sort((a,b)=>b.t-a.t);}
        }).then(paint);
        const week=(async()=>{
          const keys=["batt","odo","pow","fuel","volume"].filter(k=>st[id[k]]&&(hasFuel||(k!=="fuel"&&k!=="volume")));
          /* four weeks of history are read again only after the car moved or its fuel changed, on a new day, or after ten minutes */
          const seen=JSON.stringify([vehKey,zone(),t28,cap,hasFuel,cfg.fuel_tank_l,cfg.fuel_max,cfg.refuel_source,...["odo","fuel","volume","fuelRange"].map(k=>[id[k],st[id[k]]?.state,st[id[k]]?.attributes?.unit_of_measurement])]);
          if(x.days&&x.weekSeen===seen&&real-x.weekAt<TODAY_WEEK_TTL_MS)return;
          try{
            const [res,fctx]=await Promise.all([hass.callWS({type:"history/history_during_period",start_time:iso(t28),end_time:iso(real),entity_ids:keys.map(k=>id[k]),include_start_time_state:true,significant_changes_only:false,minimal_response:true,no_attributes:true}),
              hasFuel&&st[id.fuelRange]?loadFuelCtx(hass,st,id,cfg,t28,real,my).catch(()=>null):null]);
            const raw={ac:[],dc:[]};for(const k of ["batt","odo","pow","fuel","volume"])raw[k]=rowsOf(res&&res[id[k]]);
            if(!litreUnit(st[id.volume]?.attributes?.unit_of_measurement))raw.volume=[];
            raw.cfg=cfg;raw.k=rawUnits(hass,st,id);if(fctx)raw.fuelCtx=fctx;fuelLitres(raw,cfg);
            const m=model(raw,real,cap,t28,TODAY_USUAL_DAYS+1,true,zone()),first=raw.odo.find(p=>Number.isFinite(num(p[1])));
            m.firstReading=first?Math.max(first[0],t28):NaN;
            x.usual=todayUsualKm(m,raw.k.odo);x.days=m.days.slice(-7);
            const whole=my===reqId&&(fctx!==null||!hasFuel||!st[id.fuelRange]); /* an interrupted or incomplete read is never kept */
            x.weekSeen=whole?seen:null;x.weekAt=real;
          }catch(_){if(!x.days)x.days=null;}
        })().then(paint);
        await Promise.all([cost,prices,week]);
        return;
      }
      if(costView&&hass.companionRequest){
        if(typeof card._compOpenFuel==="number")showDay(card._compOpenFuel); /* Fuel history from the card strip */
        await costs.load();
        /* the same window as History (the shared period): charging, refuelling and every total follow it */
        const FU=window.__DEEPAL_COMPANION_FUEL,F=K.haFmt(hass),start=wkStart(off,real),next=Math.min(wkEnd(off,real),energyDayStart(1,zone(),real)),lang=hass.locale?.language||hass.language||"en";
        paintNav(lang);
        /* every total of the tab, the distance and the cost per km are the backend's (expenses_get); the rows only fill the list and the chart */
        const until=Math.min(next-1,real),readExpenses=()=>hass.companionRequest("expenses_get",{start_time:new Date(start).toISOString(),end_time:new Date(until).toISOString(),distance:true}).catch(()=>null);
        const [available,fuel,expenses]=await Promise.all([EN.loadChargingSessions(card),FU?.loadMonth?FU.loadMonth(card,start,next):null,readExpenses()]);
        if(my!==reqId||stop||!d.isConnected)return; /* a detached sheet sends no odometer request */
        const charges=available.rows;
        const m={chg:charges,days:[],t0:charges.length?charges[0].s:real,now:real};
        const ctx={cap,lang,fmt:F,U:unitsOf(hass,st[id.odo]),now:real,currency:hass.config?.currency};
        const tl={start,end:Math.min(next,real),month:start,next,now:real,mode:custom?"custom":period,fuel,expenses,fm:fuel&&!fuel.error?FU.fmt(hass,fuel.currency):null,money:v=>costs.money(v),canEdit:hass.user?.is_admin!==false,css:FU?.css||"",
          name:g=>{const r=costs.record(g)||g.assignment;return r?.profile?profileName(r.profile):"";}};
        costs.tl=tl;costs.ctx=ctx;
        /* after a price change: the rows follow at once and the new totals are read from the backend before they are shown */
        let current=true; /* the first paint follows the read above */
        m.costTimeline={paint:async()=>{
          if(!current){
            const fresh=new Map(costTimelineCharges(m.chg,tl,ctx).map(r=>[r.id,r.html]));
            body()?.querySelectorAll('.cct-c[data-charge]').forEach(row=>{const html=fresh.get(row.dataset.charge);if(html&&html!==row._html){const box=document.createElement("template");box.innerHTML=html;box.content.firstChild._html=html;row.replaceWith(box.content.firstChild);}});
            const totals=await readExpenses();if(costs.tl!==tl)return;tl.expenses=totals; /* a failed read: the old total no longer matches the prices, so it is unknown */
          }
          current=false;const top=body()?.querySelector('.cct-top');if(top)top.innerHTML=costTimelineTop(m.chg,tl,ctx);}};
        if(blocked())return; /* an editor opened while this was read is never replaced */
        costs.archiveOnly=true;const back=first?null:keepPlace();
        body().innerHTML=renderCostTimeline(charges,tl,ctx);paintNav(lang);
        if(available.warning){const note=document.createElement("p");note.className="cc-info";note.textContent=available.warning;body().prepend(note);}
        if(fuel&&!fuel.error){ /* plug-in hybrid: one list, the charges mixed with the refuellings (their editors stay the fuel module's) */
          await FU.mountHistory(body(),card,{data:fuel,host:body().querySelector('.cct-fuel'),merge:{title:T("Transactions"),rows:costTimelineCharges(charges,tl,ctx),note:costTimelineCount} /* the same title a battery-only car gets, and true after the window moves */,follow:showDay,reload:()=>run(false,true)});
          if(my!==reqId||stop)return;
        }
        /* what Today asked for: one price editor or the Add refuelling form, opened in place */
        const want=costs.pending;costs.pending=null;
        if(want?.kind==="charge"&&tl.canEdit&&charges.some(g=>String(g.s)===want.id))costs.editor=want.id;
        costs.decorate(m,ctx);back?.();
        if(want?.kind==="refuel")[...body().querySelectorAll("[data-fh-edit]")].find(n=>n.dataset.fhEdit===want.id)?.click();
        if(want?.kind==="add")body().querySelector('[data-fh="add"]')?.click();
        if(want&&want.kind!=="list")body().querySelector(".fh-edit,.cc-editor form")?.scrollIntoView?.({block:"center"});
        return;
      }
      costs.archiveOnly=false;
