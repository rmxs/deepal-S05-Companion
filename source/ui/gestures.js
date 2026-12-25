/* BF-018: a chart hint names the input the device has (touch, mouse, or both on a hybrid) and follows a change. */
const INPUT_QUERIES=['(any-pointer: coarse)','(any-pointer: fine)','(any-hover: hover)'];
if(!customElements.get('deepal-companion-input-hint'))customElements.define('deepal-companion-input-hint',class extends HTMLElement{
  connectedCallback(){
    this._queries=INPUT_QUERIES.map(query=>matchMedia(query));
    this._paint=()=>{const [coarse,fine,hover]=this._queries.map(query=>query.matches),text=this.getAttribute('data-'+(!coarse?'mouse':fine&&hover?'both':'touch'));if(this.textContent!==text)this.textContent=text;};
    this._queries.forEach(query=>query.addEventListener('change',this._paint));this._paint();
  }
  disconnectedCallback(){this._queries?.forEach(query=>query.removeEventListener('change',this._paint));}
});
const inputHint=(touch,mouse,both)=>'<deepal-companion-input-hint data-touch="'+esc(touch)+'" data-mouse="'+esc(mouse)+'" data-both="'+esc(both)+'"></deepal-companion-input-hint>';
const zoomHint=()=>inputHint(T('Pinch to zoom · Drag to move'),T('Ctrl/⌘ + scroll to zoom · Drag to move'),T('Pinch or Ctrl/⌘ + scroll to zoom · Drag to move'));
const chartTapHint=()=>inputHint(T('Tap the chart to see the values at that moment.'),T('Click the chart to see the values at that moment.'),T('Select a point on the chart to see its values.'));
function mountChartZoom(host,bounds,onRange,options={}) {
  let range=null,seed=null,pinching=false,pan=null,destroyed=false,navigating=false,lockedSelection=false,suppressClick=false,clickTimer=null,selectionStyle=null;
  const pointers=new Map(),bar=document.createElement('div'),style=document.createElement('style'),priorTouchAction=host.style.touchAction;
  const minSpan=()=>{const value=Number(options.minSpan);return Number.isFinite(value)&&value>0?value:60000;};
  const full=()=>{const b=bounds?.()||{},start=Number(b.start),end=Number(b.end);return Number.isFinite(start)&&Number.isFinite(end)&&end>start?{start,end}:null;};
  const domain=()=>{const b=full();if(!b)return {start:0,end:0};if(range&&Number.isFinite(range.start)&&Number.isFinite(range.end)&&range.end>range.start){const start=Math.max(b.start,range.start),end=Math.min(b.end,range.end);if(end>start)return {start,end};}return b;};
  if(options.initial&&Number.isFinite(options.initial.start)&&Number.isFinite(options.initial.end)&&options.initial.end>options.initial.start){
    const b=full(),total=b?b.end-b.start:0,span=options.initial.end-options.initial.start;
    if(b){const clamped=Math.min(total,Math.max(Math.min(total,minSpan()),span)),start=Math.max(b.start,Math.min(b.end-clamped,options.initial.start));range=clamped>=total*.999999?null:{start,end:start+clamped};}
    else range={start:options.initial.start,end:options.initial.end};
  }
  style.textContent='.dc-chart-zoom{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin:4px 0;color:var(--ds-fg2,var(--secondary-text-color));font:inherit}.dc-chart-zoom span{font-size:11px;line-height:1.4}.dc-chart-zoom button{display:grid;place-items:center;flex:0 0 32px;width:32px;height:32px;padding:6px;border:0;border-radius:50%;background:transparent;color:inherit;cursor:pointer}.dc-chart-zoom button:hover:not(:disabled){background:var(--ds-soft,var(--secondary-background-color))}.dc-chart-zoom button:disabled{opacity:.3;cursor:default}.dc-chart-zoom button:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}.dc-chart-zoom svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}'
    +'.dc-chart-zoom-host{touch-action:pan-y}'
    +'.dc-chart-zoom-host[data-zoomed="1"],.dc-chart-zoom-host[data-zoomed="1"] *{cursor:grab}'
    +'.dc-chart-zoom-host[data-dragging="1"],.dc-chart-zoom-host[data-dragging="1"] *{cursor:grabbing!important;user-select:none!important;-webkit-user-select:none!important}'
    +'.dc-chart-zoom-host[data-dragging="1"] .en-tip,.dc-chart-zoom-host[data-dragging="1"] .energy-tip,.dc-chart-zoom-host[data-dragging="1"] .curve-reading{display:none!important}';
  bar.className='dc-chart-zoom';bar.setAttribute('role','group');bar.setAttribute('aria-label',T('Chart zoom'));
  bar.innerHTML='<span>'+zoomHint()+'</span><button type="button" data-chart-zoom="reset" aria-label="'+esc(T('Reset zoom'))+'" title="'+esc(T('Reset zoom'))+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10a9 9 0 1 1 2.6 8.4M3 4v6h6"/></svg></button>';
  host.before(style);if(options.controlsHost){options.controlsHost.append(bar);bar.style.cssText='margin:0 0 0 auto;min-width:0';}else host.before(bar);
  host.classList.add('dc-chart-zoom-host');host.style.touchAction='pan-y';
  const setAttr=(name,on)=>{if(on)host.dataset[name]='1';else delete host.dataset[name];};
  const paint=()=>{const view=domain();host.dataset.zoomStart=String(view.start);host.dataset.zoomEnd=String(view.end);setAttr('zoomed',!!range);bar.querySelector('[data-chart-zoom=reset]').disabled=!range;};
  const apply=(start,span)=>{if(destroyed)return range;const b=full();if(!b)return range;const total=b.end-b.start;if(!Number.isFinite(start)||!Number.isFinite(span)||!(total>0))return range;
    span=Math.min(total,Math.max(Math.min(total,minSpan()),span));if(!(span>0))return range;start=Math.max(b.start,Math.min(b.end-span,start));
    const next=span>=total*.999999?null:{start,end:start+span};
    if((!range&&!next)||(range&&next&&Math.abs(range.start-next.start)<1e-6&&Math.abs(range.end-next.end)<1e-6))return range;
    range=next;paint();onRange?.(range);return range;};
  const zoom=(factor,fraction=.5)=>{if(!Number.isFinite(factor)||factor<=0)return;const view=domain(),span=(view.end-view.start)*factor;if(!Number.isFinite(span))return;apply(view.start+(view.end-view.start)*fraction-span*fraction,span);};
  const reset=()=>{range=null;paint();onRange?.(null);};
  bar.addEventListener('click',event=>{if(!event.target.closest('[data-chart-zoom=reset]'))return;event.preventDefault();event.stopPropagation();reset();});
  const geometry=()=>{const [a,b]=[...pointers.values()];return {distance:Math.max(10,Math.hypot(a.x-b.x,a.y-b.y)),middle:(a.x+b.x)/2};};
  const fraction=clientX=>{const rect=host.getBoundingClientRect();return Math.max(0,Math.min(1,(clientX-rect.left)/Math.max(1,rect.width)));};
  const startNavigation=()=>{if(navigating)return;navigating=true;try{options.onNavigateStart?.();}catch(_){}};
  const endNavigation=()=>{if(!navigating)return;navigating=false;try{options.onNavigateEnd?.();}catch(_){}};
  const lockSelection=()=>{if(lockedSelection)return;lockedSelection=true;const root=document.documentElement;selectionStyle={userSelect:root.style.userSelect,webkitUserSelect:root.style.webkitUserSelect};root.style.userSelect='none';root.style.webkitUserSelect='none';};
  const unlockSelection=()=>{if(!lockedSelection)return;lockedSelection=false;const root=document.documentElement;root.style.userSelect=selectionStyle?.userSelect||'';root.style.webkitUserSelect=selectionStyle?.webkitUserSelect||'';selectionStyle=null;};
  const capture=id=>{try{host.setPointerCapture(id);}catch(_){}};
  const release=id=>{try{if(host.hasPointerCapture?.(id))host.releasePointerCapture(id);}catch(_){}};
  const onPointerDown=event=>{
    if(destroyed)return;
    if(event.pointerType==='mouse'&&event.button!==0)return;
    pointers.set(event.pointerId,{x:event.clientX,y:event.clientY,startX:event.clientX,startY:event.clientY,pointerType:event.pointerType||'mouse',ignored:false});
    if(pointers.size!==2)return;
    if(pan){release(pan.pointerId);pan=null;setAttr('dragging',false);unlockSelection();}
    pinching=true;seed={...geometry(),view:{...domain()}};setAttr('pinching',true);startNavigation();
    if(event.cancelable)event.preventDefault();event.stopPropagation();
    for(const id of pointers.keys())capture(id);
  };
  const onPointerMove=event=>{
    if(destroyed)return;
    const pointer=pointers.get(event.pointerId);
    if(pointer){pointer.x=event.clientX;pointer.y=event.clientY;}
    if(pinching){
      if(pointers.size!==2||!seed)return;
      if(event.cancelable)event.preventDefault();event.stopPropagation();
      const current=geometry(),base=seed.view.end-seed.view.start,span=base*seed.distance/current.distance,anchor=seed.view.start+fraction(seed.middle)*base;
      apply(anchor-fraction(current.middle)*span,span);return;
    }
    if(pan){
      if(event.pointerId!==pan.pointerId)return;
      if(event.cancelable)event.preventDefault();event.stopPropagation();
      const width=host.getBoundingClientRect().width||1;
      apply(pan.viewStart-(event.clientX-pan.startX)/width*pan.span,pan.span);return;
    }
    if(!pointer||pointers.size!==1||!range||pointer.ignored)return;
    const dx=event.clientX-pointer.startX,dy=event.clientY-pointer.startY,threshold=event.pointerType==='mouse'?5:8;
    if(event.pointerType==='mouse'){if(Math.abs(dx)<threshold||Math.abs(dx)<Math.abs(dy))return;}
    else if(!(Math.abs(dx)>=threshold&&Math.abs(dx)>Math.abs(dy)*1.2)){if(Math.abs(dy)>=threshold&&Math.abs(dy)>=Math.abs(dx))pointer.ignored=true;return;}
    const view=domain();
    pan={pointerId:event.pointerId,startX:pointer.startX,viewStart:view.start,span:view.end-view.start};
    setAttr('dragging',true);lockSelection();startNavigation();capture(event.pointerId);
    if(event.cancelable)event.preventDefault();event.stopPropagation();
    const width=host.getBoundingClientRect().width||1;
    apply(pan.viewStart-(event.clientX-pan.startX)/width*pan.span,pan.span);
  };
  const finishPointer=event=>{
    if(!pointers.has(event.pointerId))return;
    const activePan=!!pan&&pan.pointerId===event.pointerId,activePinch=pinching;
    pointers.delete(event.pointerId);
    if(activePan){
      pan=null;setAttr('dragging',false);unlockSelection();suppressClick=true;if(clickTimer)clearTimeout(clickTimer);clickTimer=setTimeout(()=>{suppressClick=false;clickTimer=null;},60);
    }
    if(activePinch&&pointers.size<2){pinching=false;seed=null;setAttr('pinching',false);if(pointers.size===1)for(const remaining of pointers.values()){remaining.startX=remaining.x;remaining.startY=remaining.y;remaining.ignored=false;}}
    if(activePan||activePinch||pointers.size===0)release(event.pointerId);
    if(!pointers.size){pan=null;pinching=false;seed=null;setAttr('dragging',false);setAttr('pinching',false);unlockSelection();endNavigation();}
  };
  const onLostCapture=event=>{if(event.target!==host)return;if(pan&&pan.pointerId===event.pointerId)finishPointer(event);else if(pinching&&pointers.has(event.pointerId))finishPointer(event);};
  const onWheel=event=>{
    if(destroyed)return;
    if(event.ctrlKey||event.metaKey){
      const raw=Math.abs(event.deltaY)>=Math.abs(event.deltaX)?event.deltaY:event.deltaX;
      if(!Number.isFinite(raw)||!raw)return;
      if(event.cancelable)event.preventDefault();
      zoom(raw>0?1.25:.8,fraction(event.clientX));return;
    }
    if(!range)return;
    const width=host.getBoundingClientRect().width||1,factor=mode=>mode===1?16:mode===2?Math.max(1,width):1,dx=event.deltaX*factor(event.deltaMode),dy=event.deltaY*factor(event.deltaMode);
    if(Math.abs(dx)>Math.abs(dy)&&Math.abs(dx)>0){
      if(event.cancelable)event.preventDefault();
      const view=domain(),span=view.end-view.start;apply(view.start+dx/Math.max(1,width)*span,span);
    }
  };
  const onKeyDown=event=>{
    if(destroyed||!range||!event.shiftKey||event.altKey||event.ctrlKey||event.metaKey)return;
    if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
    const view=domain(),span=view.end-view.start;if(!(span>0))return;
    if(event.cancelable)event.preventDefault();event.stopPropagation();
    apply(view.start+(event.key==='ArrowRight'?1:-1)*span*.1,span);
  };
  const onClick=event=>{if(!suppressClick)return;suppressClick=false;if(clickTimer){clearTimeout(clickTimer);clickTimer=null;}event.preventDefault();event.stopPropagation();};
  const onSelectStart=event=>{if(pan||pinching)event.preventDefault();};
  const onDragStart=event=>{if(pan||pinching)event.preventDefault();};
  host.addEventListener('pointerdown',onPointerDown,true);
  host.addEventListener('pointermove',onPointerMove,true);
  host.addEventListener('pointerup',finishPointer,true);
  host.addEventListener('pointercancel',finishPointer,true);
  host.addEventListener('lostpointercapture',onLostCapture,true);
  host.addEventListener('wheel',onWheel,{passive:false});
  host.addEventListener('keydown',onKeyDown,true);
  host.addEventListener('click',onClick,true);
  host.addEventListener('selectstart',onSelectStart,true);
  host.addEventListener('dragstart',onDragStart,true);
  paint();
  const control={
    reset,
    panBy(delta){if(!range||!Number.isFinite(delta))return;const view=domain();apply(view.start+delta,view.end-view.start);},
    zoomBy(factor,fraction){zoom(factor,fraction);},
    isZoomed:()=>!!range,
    view:()=>domain(),
    destroy(){
      if(destroyed)return;destroyed=true;if(clickTimer){clearTimeout(clickTimer);clickTimer=null;}
      for(const id of [...pointers.keys()])release(id);pointers.clear();pan=null;pinching=false;seed=null;
      unlockSelection();endNavigation();
      host.removeEventListener('pointerdown',onPointerDown,true);
      host.removeEventListener('pointermove',onPointerMove,true);
      host.removeEventListener('pointerup',finishPointer,true);
      host.removeEventListener('pointercancel',finishPointer,true);
      host.removeEventListener('lostpointercapture',onLostCapture,true);
      host.removeEventListener('wheel',onWheel,false);
      host.removeEventListener('keydown',onKeyDown,true);
      host.removeEventListener('click',onClick,true);
      host.removeEventListener('selectstart',onSelectStart,true);
      host.removeEventListener('dragstart',onDragStart,true);
      bar.remove();style.remove();host.classList.remove('dc-chart-zoom-host');
      delete host.dataset.zoomed;delete host.dataset.dragging;delete host.dataset.pinching;delete host.dataset.zoomStart;delete host.dataset.zoomEnd;
      host.style.touchAction=priorTouchAction||'';
      if(host._dcChartZoom===control)delete host._dcChartZoom;
    }
  };
  return control;
}

function startGridReorder(e,g,row,list,onDrop,onEnd) {
      /* two-column lists: the row follows the pointer in both directions and the others slide into the neighbouring cell */
      e.preventDefault();
      const rows = [...list.children], from = rows.indexOf(row), rc = rows.map((r) => r.getBoundingClientRect()), x0 = e.clientX, y0 = e.clientY;
      const L = Math.min(...rc.map((r) => r.left)), T = Math.min(...rc.map((r) => r.top)), R = Math.max(...rc.map((r) => r.right)), B = Math.max(...rc.map((r) => r.bottom));
      const mx = rc[from].left + rc[from].width / 2, my = rc[from].top + rc[from].height / 2;
      let to = from;
      try { g.setPointerCapture(e.pointerId); } catch (_) {}
      row.classList.add("drag"); list.classList.add("dragging");
      const move = (ev) => {
        const cx = Math.min(R, Math.max(L, mx + ev.clientX - x0)), cy = Math.min(B, Math.max(T, my + ev.clientY - y0));
        row.style.transform = `translate(${cx - mx}px,${cy - my}px)`;
        let best = from, bd = Infinity;
        rc.forEach((r, i) => { const d = Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy); if (d < bd - 0.5) { bd = d; best = i; } });
        to = best;
        rows.forEach((r, i) => { if (i === from) return; const j = to < from && i >= to && i < from ? i + 1 : to > from && i > from && i <= to ? i - 1 : i; r.style.transform = j === i ? "" : `translate(${rc[j].left - rc[i].left}px,${rc[j].top - rc[i].top}px)`; });
      };
      const end = (ev) => {
        g.removeEventListener("pointermove", move); g.removeEventListener("pointerup", end); g.removeEventListener("pointercancel", end);
        try { g.releasePointerCapture(e.pointerId); } catch (_) {}
        rows.forEach((r) => { r.style.transform = ""; }); row.classList.remove("drag"); list.classList.remove("dragging");
        if (ev.type === "pointerup" && to !== from) onDrop(from, to);
        onEnd();
      };
      g.addEventListener("pointermove", move); g.addEventListener("pointerup", end); g.addEventListener("pointercancel", end);
}
function startReorder(e,g,row,list,onDrop,onEnd=()=>{}) {
      e.preventDefault();
      if (list.classList.contains("cols")) return startGridReorder(e,g,row,list,onDrop,onEnd);
      const rows = [...list.children], from = rows.indexOf(row), rc = rows.map((r) => r.getBoundingClientRect()), y0 = e.clientY;
      const gap = rows.length > 1 ? Math.max(0, rc[1].top - rc[0].bottom) : 0, step = rc[from].height + gap, lo = rc[0].top - rc[from].top, hi = rc[rows.length - 1].top - rc[from].top;
      let to = from;
      try { g.setPointerCapture(e.pointerId); } catch (_) {}
      row.classList.add("drag"); list.classList.add("dragging");
      const move = (ev) => {
        const dy = Math.min(hi, Math.max(lo, ev.clientY - y0)); row.style.transform = `translateY(${dy}px)`;
        const mid = rc[from].top + rc[from].height / 2 + dy; to = from;
        rc.forEach((r, i) => { const mc = r.top + r.height / 2; /* the drag is clamped so the row's middle can at best reach the first/last row's middle: that must count (otherwise the first and last positions are unreachable) */ if (i < from && mid < mc + 1) to = Math.min(to, i); if (i > from && mid > mc - 1) to = Math.max(to, i); });
        rows.forEach((r, i) => { if (i === from) return; r.style.transform = to < from && i >= to && i < from ? `translateY(${step}px)` : to > from && i > from && i <= to ? `translateY(${-step}px)` : ""; });
      };
      const end = (ev) => {
        g.removeEventListener("pointermove", move); g.removeEventListener("pointerup", end); g.removeEventListener("pointercancel", end);
        try { g.releasePointerCapture(e.pointerId); } catch (_) {}
        rows.forEach((r) => { r.style.transform = ""; }); row.classList.remove("drag"); list.classList.remove("dragging");
        if (ev.type === "pointerup" && to !== from)onDrop(from,to);
        onEnd();
      };
      g.addEventListener("pointermove", move); g.addEventListener("pointerup", end); g.addEventListener("pointercancel", end);
}

