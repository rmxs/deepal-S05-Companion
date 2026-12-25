  let todayView=false;
  if(get()?.companionRequest&&!options.chartOnly){
    const MODES=[["today",T("Today")],["energy",T("History")],["costs",T("Costs")]];
    const tabs=document.createElement("div");tabs.className="en-cost-tabs";
    todayView=true;costs.ownTab=true; /* prices and their profiles have their own tab: History shows no second cost summary */
    if(card._compOpenCosts){card._compOpenCosts=false;costView=true;todayView=false;}
    const now=()=>costView?"costs":todayView?"today":"energy";
    tabs.innerHTML=MODES.map(([key,label])=>'<button data-en-mode="'+key+'" aria-pressed="'+(key===now())+'">'+esc(label)+'</button>').join("");
    d.insertBefore(tabs,body());
    const busySay=()=>{costs.message=T("Save or close the location editor first.");const status=costs.editorNode?.querySelector("[role=status]");if(status){status.hidden=false;status.textContent=costs.message;}};
    /* false while something typed would be lost: the tab stays and says so */
    const show=mode=>{
      if(costs.dirty||costs.saving||(costs.editor==="profiles"&&costs.autoTimer)){busySay();return false;}
      if(costView&&mode!=="costs"&&refuelTyped())return false;
      costView=mode==="costs";todayView=mode==="today";
      costs.editor=null;costs.message="";drOpen=false;drEditor?.destroy();drEditor=null;selT=null;
      tabs.querySelectorAll("button").forEach(n=>n.setAttribute("aria-pressed",String(n.dataset.enMode===mode)));
      dropZooms(body());body().innerHTML=LOAD();run(true,true);return true;
    };
    tabs.addEventListener("click",event=>{const button=event.target.closest("[data-en-mode]");if(button)show(button.dataset.enMode);});
    /* Today's shortcuts: a tab, one price editor in Costs, the Add refuelling form, or one of the user's profiles on a charge */
    d.addEventListener("click",async event=>{
      if(!todayView)return;
      const b=event.target.closest?.("[data-td-go],[data-td-price],[data-td-add],[data-td-assign]");if(!b||b.disabled)return;
      event.preventDefault();
      if(b.dataset.tdGo){if(b.dataset.tdGo==="costs"){costs.pending={kind:"list"};custom=null;period=b.dataset.tdPeriod||"month";off=0;}show(b.dataset.tdGo);return;}
      if(b.dataset.tdPrice){costs.pending={kind:b.dataset.tdPrice,id:b.dataset.id};showDay(Number(b.dataset.t));show("costs");return;}
      if("tdAdd" in b.dataset){costs.pending={kind:"add"};show("costs");return;}
      const box=b.closest(".td-price"),say=text=>{const p=box?.querySelector(".td-say");if(p){p.hidden=!text;p.textContent=text||"";}};
      if(box?._busy)return;box._busy=true;say("");
      const buttons=[...box.querySelectorAll("button")];buttons.forEach(n=>n.disabled=true);b.setAttribute("aria-busy","true");
      try{
        await get().companionRequest("charge_profile_assign",{session_id:b.dataset.id,profile_id:b.dataset.tdAssign});
        await costs.load();card._loadRemote?.(); /* the card's own reminder follows at once */
        if(d.isConnected&&todayView)await run(false,true);
      }catch(error){say(tError(error?.message||String(error)));}
      finally{box._busy=false;b.removeAttribute("aria-busy");buttons.forEach(n=>n.disabled=false);}
    });
  }
  /* costs tab timeline: the tap/keyboard read-out of the cost chart */
  const cctShow=(g)=>{const tip=g?.closest('.cct-chart')?.querySelector('.cct-tip');if(!tip)return;tip.textContent=g.dataset.tip||'';tip.hidden=!g.dataset.tip;g.closest('svg').querySelectorAll('[data-cct-week]').forEach(n=>n.classList.toggle('on',n===g));};
  d.addEventListener("click",event=>{
    const week=event.target.closest?.('[data-cct-week]');if(week){cctShow(week);return;}
    /* anywhere on a charge row opens what its pencil opens */
    const row=costView&&event.target.closest?.('.cct-c[data-charge]');if(row&&!event.target.closest("button"))row.querySelector('[data-cc="session"]')?.click();
  });
  d.addEventListener("keydown",event=>{
    const week=event.target.closest?.('[data-cct-week]');if(!week)return;
    if(event.key==="Enter"||event.key===" "){event.preventDefault();cctShow(week);return;}
    if(!["ArrowLeft","ArrowRight"].includes(event.key))return;event.preventDefault();
    const all=[...week.closest('svg').querySelectorAll('[data-cct-week]')],i=Math.max(0,Math.min(all.length-1,all.indexOf(week)+(event.key==="ArrowRight"?1:-1)));all[i].focus();cctShow(all[i]);
  });
