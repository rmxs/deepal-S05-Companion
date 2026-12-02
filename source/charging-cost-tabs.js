  if(get()?.companionRequest&&!options.chartOnly){
    const tabs=document.createElement("div");tabs.className="en-cost-tabs";
    tabs.innerHTML='<button data-en-mode="energy" aria-pressed="true">'+esc(T("Energy"))+'</button><button data-en-mode="costs" aria-pressed="false">'+esc(T("Costs"))+'</button>';
    d.insertBefore(tabs,body());
    if(card._compOpenCosts){card._compOpenCosts=false;costView=true;tabs.querySelectorAll("button").forEach(n=>n.setAttribute("aria-pressed",String(n.dataset.enMode==="costs")));}
    tabs.addEventListener("click",event=>{
      const button=event.target.closest("[data-en-mode]");if(!button)return;
      if(costs.dirty||(button.dataset.enMode==="costs"&&costs.editor==="profiles"&&(costs.autoTimer||costs.saving))){costs.message=T("Save or close the location editor first.");const status=costs.editorNode?.querySelector("[role=status]");if(status){status.hidden=false;status.textContent=costs.message;}return;}
      costView=button.dataset.enMode==="costs";
      if(costView&&costs.editor==="profiles")costs.editor=null; /* Charging profiles live on the Energy tab only */
      tabs.querySelectorAll("button").forEach(n=>n.setAttribute("aria-pressed",String(n===button)));
      body().innerHTML=LOAD();run(true,true);
    });
  }
  /* costs tab timeline: month navigator and the tap/keyboard read-out of the cost-per-week chart */
  const cctShow=(g)=>{const tip=g?.closest('.cct-chart')?.querySelector('.cct-tip');if(!tip)return;tip.textContent=g.dataset.tip||'';tip.hidden=!g.dataset.tip;g.closest('svg').querySelectorAll('[data-cct-week]').forEach(n=>n.classList.toggle('on',n===g));};
  d.addEventListener("click",event=>{
    const week=event.target.closest?.('[data-cct-week]');if(week){cctShow(week);return;}
    const button=event.target.closest?.('[data-cct-month]');if(!button||button.disabled||!costView)return;
    if(costs.dirty){const status=d.querySelector(".cc-editor [role=status]");if(status){status.hidden=false;status.textContent=T("Save or close the editor before changing dates.");}return;}
    /* an open refuelling editor or Add form with typed values keeps the month: changing it would drop what was typed */
    if([...d.querySelectorAll(".fh-x .fh-edit input")].some(input=>input.value!==input.defaultValue)){const status=d.querySelector(".fh-x [data-fh-status]");if(status){status.hidden=false;status.setAttribute("role","status");status.textContent=T("Save or close the editor before changing dates.");}return;}
    const view=window.__DEEPAL_COMPANION_FUEL?.view(card);if(view)view.month=Number(button.dataset.cctMonth);
    startPeriodLoading();run(true,true);
  });
  d.addEventListener("keydown",event=>{
    const week=event.target.closest?.('[data-cct-week]');if(!week)return;
    if(event.key==="Enter"||event.key===" "){event.preventDefault();cctShow(week);return;}
    if(!["ArrowLeft","ArrowRight"].includes(event.key))return;event.preventDefault();
    const all=[...week.closest('svg').querySelectorAll('[data-cct-week]')],i=Math.max(0,Math.min(all.length-1,all.indexOf(week)+(event.key==="ArrowRight"?1:-1)));all[i].focus();cctShow(all[i]);
  });
  /* the refuelling editor in the costs tab: a focused field is brought to the middle of the view, again when the on-screen
     keyboard resizes the viewport, so the keyboard never covers it (the room below is the .cct padding in the CSS) */
  const vv=window.visualViewport;let vvFit=null;
  const fit=field=>{if(!field?.isConnected)return;field.scrollIntoView?.({block:"center",behavior:matchMedia?.("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});};
  d.addEventListener("focusin",event=>{
    const field=event.target;if(!field.matches?.('.cct .fh-edit input'))return;
    requestAnimationFrame(()=>fit(field));
    if(vv){if(vvFit)vv.removeEventListener("resize",vvFit);vvFit=()=>{vv.removeEventListener("resize",vvFit);vvFit=null;if(field.getRootNode()?.activeElement===field)fit(field);};vv.addEventListener("resize",vvFit);}
  });
  const vvStop=()=>{if(vvFit){vv.removeEventListener("resize",vvFit);vvFit=null;}};
  d.addEventListener("focusout",event=>{if(!event.relatedTarget?.matches?.('.cct .fh-edit input'))vvStop();});
  {const cleanup=d.energyCleanup;d.energyCleanup=()=>{vvStop();cleanup?.();};} /* the sheet's cleanup (energy.js) also drops a waiting keyboard listener */
