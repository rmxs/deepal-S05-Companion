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
const zoomHint=()=>inputHint(T('Pinch to zoom'),T('Ctrl/⌘ + scroll to zoom'),T('Pinch or Ctrl/⌘ + scroll to zoom'));
const chartTapHint=()=>inputHint(T('Tap the chart to see the values at that moment.'),T('Click the chart to see the values at that moment.'),T('Select a point on the chart to see its values.'));
function mountChartZoom(host,bounds,onRange,options={}) {
  let range=options.initial||null,seed=null,pinching=false;
  const pointers=new Map(),bar=document.createElement('div'),style=document.createElement('style');
  style.textContent='.dc-chart-zoom{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin:4px 0;color:var(--ds-muted,var(--secondary-text-color));font:inherit}.dc-chart-zoom span{font-size:11px;line-height:1.4}.dc-chart-zoom button{display:grid;place-items:center;flex:0 0 32px;width:32px;height:32px;padding:6px;border:0;border-radius:50%;background:transparent;color:inherit;cursor:pointer}.dc-chart-zoom button:hover:not(:disabled){background:var(--ds-soft,var(--secondary-background-color))}.dc-chart-zoom button:disabled{opacity:.3;cursor:default}.dc-chart-zoom button:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}.dc-chart-zoom svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}';
  bar.className='dc-chart-zoom';bar.setAttribute('role','group');bar.setAttribute('aria-label',T('Chart zoom'));
  bar.innerHTML='<span>'+zoomHint()+'</span><button type="button" data-chart-zoom="reset" aria-label="'+esc(T('Reset zoom'))+'" title="'+esc(T('Reset zoom'))+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10a9 9 0 1 1 2.6 8.4M3 4v6h6"/></svg></button>';
  host.before(style);if(options.controlsHost){options.controlsHost.append(bar);bar.style.cssText='margin:0 0 0 auto;min-width:0';}else host.before(bar);host.style.touchAction='none';
  const domain=()=>range||bounds();
  const paint=()=>{const view=domain();host.dataset.zoomStart=String(view.start);host.dataset.zoomEnd=String(view.end);bar.querySelector('[data-chart-zoom=reset]').disabled=!range;};
  const apply=(start,span)=>{const full=bounds(),total=full.end-full.start;span=Math.min(total,Math.max(Math.min(total,options.minSpan||60000),span));start=Math.max(full.start,Math.min(full.end-span,start));range=span>=total*.999999?null:{start,end:start+span};paint();onRange(range);};
  const zoom=(factor,fraction=.5)=>{const view=domain(),span=(view.end-view.start)*factor;apply(view.start+(view.end-view.start)*fraction-span*fraction,span);};
  bar.addEventListener('click',event=>{if(!event.target.closest('[data-chart-zoom=reset]'))return;event.preventDefault();event.stopPropagation();range=null;paint();onRange(null);});
  const geometry=()=>{const [a,b]=[...pointers.values()];return {distance:Math.max(10,Math.hypot(a.x-b.x,a.y-b.y)),middle:(a.x+b.x)/2};};
  const fraction=middle=>{const rect=host.getBoundingClientRect();return Math.max(0,Math.min(1,(middle-rect.left)/Math.max(1,rect.width)));};
  host.addEventListener('pointerdown',event=>{pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});if(pointers.size!==2)return;pinching=true;seed={...geometry(),view:{...domain()}};event.preventDefault();event.stopPropagation();for(const id of pointers.keys())try{host.setPointerCapture(id);}catch(_){};},true);
  host.addEventListener('pointermove',event=>{if(pointers.has(event.pointerId))pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});if(!pinching)return;event.preventDefault();event.stopPropagation();if(pointers.size!==2||!seed)return;const current=geometry(),span=(seed.view.end-seed.view.start)*seed.distance/current.distance,anchor=seed.view.start+fraction(seed.middle)*(seed.view.end-seed.view.start);apply(anchor-fraction(current.middle)*span,span);},true);
  const end=event=>{pointers.delete(event.pointerId);if(pinching){event.stopPropagation();if(!pointers.size){seed=null;pinching=false;}}};host.addEventListener('pointerup',end,true);host.addEventListener('pointercancel',end,true);
  host.addEventListener('wheel',event=>{if(!event.ctrlKey&&!event.metaKey)return;event.preventDefault();zoom(event.deltaY>0?1.25:.8,fraction(event.clientX));},{passive:false});
  paint();return {reset(){range=null;paint();onRange(null);},destroy(){bar.remove();style.remove();}};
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

