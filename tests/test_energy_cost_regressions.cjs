const assert=require('assert');


module.exports=async page=>{
  await page.evaluate(async()=>{const {mountActivity}=await import('/deepal_companion/frontend/notification-activity.js'),host=document.createElement('div');document.body.append(host);const UI=window.__DEEPAL_COMPANION_UI,activity=mountActivity(host,async()=>({}),UI,()=>{},()=>window.testHass);activity.set({rows:[{id:'a',time:1700000300,start_time:1700000000,end_time:1700000300,status:'live_ended',trigger:{items:['Trunk'],unlocked:true,only_parked:true,moving:false,sensors:[{entity:'sensor.s05_total_odometer',value:'1000',reported:1700000000}]},end_trigger:{reason:'Condition cleared'}}],total:1});if(host.querySelectorAll('.activity-times span').length!==2||!host.textContent.includes('Trunk')||!host.textContent.includes('1000')||!host.textContent.includes('Condition cleared'))throw new Error('Combined activity badges and trigger details missing');activity.destroy();host.remove();});
  const zoom=await page.evaluate(async()=>{
    const UI=window.__DEEPAL_COMPANION_UI,host=document.createElement('div');host.style.cssText='width:600px;height:240px';document.body.append(host);let current;const full={start:0,end:30*86400000},control=UI.mountChartZoom(host,()=>full,range=>current=range);host.dispatchEvent(new WheelEvent('wheel',{deltaY:-1,ctrlKey:true,cancelable:true}));const half=current.end-current.start;control.reset();const box=host.getBoundingClientRect(),send=(type,id,x)=>host.dispatchEvent(new PointerEvent(type,{pointerId:id,pointerType:'touch',clientX:box.x+x,clientY:box.y+100,bubbles:true,cancelable:true}));send('pointerdown',1,250);send('pointerdown',2,350);send('pointermove',1,150);send('pointermove',2,450);const pinched=current.end-current.start;send('pointerup',1,150);send('pointerup',2,450);control.reset();const reset=current===null;control.destroy();host.remove();
    const {energyChartMarkup,bindEnergyChartZoom}=await import('/deepal_companion/frontend/companion-cost-design.js'),graph=document.createElement('div'),ha=UI.format(window.testHass),panel={t:(k,...a)=>k.replace(/\{(\d+)\}/g,(_,i)=>a[i]),costGraph:graph,_hass:window.testHass,sessionFormat:()=>({number:{format:String},money:{format:String},date:{format:ha.date},time:{format:ha.hm}})};graph.innerHTML=energyChartMarkup(panel,{}, {period:30,end:Date.now()});document.body.append(graph);bindEnergyChartZoom(panel);const count=()=>graph.querySelectorAll('.energy-col').length,before=count();graph.querySelector('.energy-plot').dispatchEvent(new WheelEvent('wheel',{deltaY:-1,ctrlKey:true,cancelable:true}));const after=count();graph.querySelector('[data-chart-zoom=reset]').click();const restored=count();graph.remove();return {half,pinched,reset,before,after,restored};
  });
  assert.equal(zoom.half,24*86400000);assert(Math.abs(zoom.pinched-10*86400000)<1);assert(zoom.reset);assert.equal(zoom.before,30);assert(zoom.after<30);assert.equal(zoom.restored,30);
  const chartNav=await page.evaluate(async()=>{
    const UI=window.__DEEPAL_COMPANION_UI,day=86400000,D=30*day,fails=[],check=(name,ok,detail)=>{if(!ok)fails.push(name+(detail?' ('+detail+')':''));};
    const mk=opts=>{const host=document.createElement('div');host.style.cssText='position:fixed;left:10px;top:10px;width:600px;height:200px;z-index:99999;background:#111';document.body.append(host);let full=opts?.full||{start:0,end:D},current=undefined,calls=0;const control=UI.mountChartZoom(host,()=>full,range=>{current=range;calls++;},opts?.options||{minSpan:3600000});const bar=()=>host.previousElementSibling?.classList?.contains('dc-chart-zoom')?host.previousElementSibling:null;const resetBtn=()=>bar()?.querySelector('[data-chart-zoom=reset]');const box=()=>host.getBoundingClientRect();const ev=(type,id,x,y,extra={})=>{const r=box(),e=new PointerEvent(type,{pointerId:id,pointerType:extra.pointerType||'touch',clientX:r.left+x,clientY:r.top+y,bubbles:true,cancelable:true,button:0,buttons:type==='pointerup'||type==='pointercancel'?0:1,...extra});host.dispatchEvent(e);return e;};const span=()=>current?current.end-current.start:(Number(host.dataset.zoomEnd)-Number(host.dataset.zoomStart));const view=()=>control.view();return {host,control,bar,resetBtn,ev,span,view,setFull:next=>{full=next;},calls:()=>calls,current:()=>current};};
    const h=mk(),host=h.host;
    check('touch-action pan-y',getComputedStyle(host).touchAction==='pan-y',getComputedStyle(host).touchAction);
    check('initial full domain',host.dataset.zoomStart==='0'&&Number(host.dataset.zoomEnd)===D&&!host.dataset.zoomed&&h.resetBtn()?.disabled===true);
    /* horizontal movement at 1x creates no pan offset and does not capture the pointer */
    h.ev('pointerdown',1,300,100);const oneMove=h.ev('pointermove',1,380,100);check('1x horizontal no pan',h.current()===undefined&&h.calls()===0&&!oneMove.defaultPrevented&&!host.dataset.dragging);h.ev('pointerup',1,380,100);
    /* pinch in, pinch out */
    h.ev('pointerdown',2,250,100);h.ev('pointerdown',3,350,100);h.ev('pointermove',2,150,100);h.ev('pointermove',3,450,100);check('pinch in',Math.abs(h.span()-10*day)<1&&host.dataset.zoomed==='1'&&getComputedStyle(host).cursor==='grab',h.span());h.ev('pointerup',2,150,100);h.ev('pointerup',3,450,100);
    h.ev('pointerdown',4,100,100);h.ev('pointerdown',5,500,100);h.ev('pointermove',4,290,100);h.ev('pointermove',5,310,100);check('pinch out to full resets range',h.current()===null&&!host.dataset.zoomed);h.ev('pointerup',4,290,100);h.ev('pointerup',5,310,100);
    /* zoom anchor under pointer */
    h.resetBtn().click();const r0=host.getBoundingClientRect();host.dispatchEvent(new WheelEvent('wheel',{deltaY:-1,ctrlKey:true,clientX:r0.left+150,bubbles:true,cancelable:true}));const anchored=h.view();check('ctrl wheel zooms around pointer',Math.abs(anchored.start+0.25*(anchored.end-anchored.start)-7.5*day)<3600000&&Math.abs((anchored.end-anchored.start)-24*day)<1,JSON.stringify(anchored));
    /* horizontal drag pan after zoom, tooltip state hooks */
    let navStart=0,navEnd=0;const probe=UI.mountChartZoom(document.createElement('div'),()=>({start:0,end:D}),()=>{},{});probe.destroy();
    const beforePan=h.view();const panChild=document.createElement('span');host.append(panChild);h.ev('pointerdown',6,300,100);h.ev('pointermove',6,260,100);panChild.dispatchEvent(new Event('lostpointercapture',{bubbles:true}));const panMove=h.ev('pointermove',6,210,100);const afterPan=h.view();check('one-finger horizontal pan',panMove.defaultPrevented&&host.dataset.dragging==='1'&&Math.abs(afterPan.start-beforePan.start-90/600*(beforePan.end-beforePan.start))<1&&Math.abs((afterPan.end-afterPan.start)-(beforePan.end-beforePan.start))<1&&document.documentElement.style.userSelect==='none',JSON.stringify({beforePan,afterPan}));h.ev('pointerup',6,210,100);panChild.remove();check('pan releases selection and drag state',!host.dataset.dragging&&document.documentElement.style.userSelect==='');
    /* vertical intent is left to the popup */
    const beforeVertical=h.view();h.ev('pointerdown',7,300,100);const vertical=h.ev('pointermove',7,303,170);const afterVertical=h.view();check('vertical drag not captured',!vertical.defaultPrevented&&!host.dataset.dragging&&afterVertical.start===beforeVertical.start&&afterVertical.end===beforeVertical.end);h.ev('pointermove',7,380,170);check('vertical gesture stays ignored',h.view().start===beforeVertical.start);h.ev('pointerup',7,380,170);
    /* boundary clamping */
    h.control.panBy(-100*day);check('left boundary clamped',h.view().start===0&&Number.isFinite(h.view().end));h.control.panBy(100*day);check('right boundary clamped',h.view().end===D&&Number.isFinite(h.view().start));h.control.reset();
    /* ordinary wheel is never intercepted, horizontal trackpad wheel pans when zoomed */
    const wheelBox=host.getBoundingClientRect();const ordinary=new WheelEvent('wheel',{deltaY:120,bubbles:true,cancelable:true});host.dispatchEvent(ordinary);check('ordinary wheel at 1x untouched',!ordinary.defaultPrevented&&!h.current());
    host.dispatchEvent(new WheelEvent('wheel',{deltaY:-1,ctrlKey:true,clientX:wheelBox.left+300,bubbles:true,cancelable:true}));const zoomedView=h.view();const ordinaryZoomed=new WheelEvent('wheel',{deltaY:120,bubbles:true,cancelable:true});host.dispatchEvent(ordinaryZoomed);const afterOrdinary=h.view();check('ordinary wheel while zoomed untouched',!ordinaryZoomed.defaultPrevented&&afterOrdinary.start===zoomedView.start);const trackpad=new WheelEvent('wheel',{deltaX:60,deltaY:0,bubbles:true,cancelable:true});host.dispatchEvent(trackpad);const afterTrackpad=h.view();check('horizontal trackpad pans',trackpad.defaultPrevented&&afterTrackpad.start>afterOrdinary.start&&Math.abs((afterTrackpad.end-afterTrackpad.start)-(zoomedView.end-zoomedView.start))<1);
    /* keyboard: Shift + arrows pan only when zoomed */
    h.control.reset();h.control.zoomBy(.5);const kbBefore=h.view();const plain=new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true});host.dispatchEvent(plain);check('plain arrow left to chart',!plain.defaultPrevented&&h.view().start===kbBefore.start);const shift=new KeyboardEvent('keydown',{key:'ArrowRight',shiftKey:true,bubbles:true,cancelable:true});host.dispatchEvent(shift);const kbAfter=h.view();check('Shift + Right pans later',shift.defaultPrevented&&Math.abs((kbAfter.start-kbBefore.start)-0.1*(kbBefore.end-kbBefore.start))<1);const back=new KeyboardEvent('keydown',{key:'ArrowLeft',shiftKey:true,bubbles:true,cancelable:true});host.dispatchEvent(back);check('Shift + Left pans earlier',back.defaultPrevented&&Math.abs(h.view().start-kbBefore.start)<1);
    /* pointer cancellation releases ownership */
    h.ev('pointerdown',8,300,100);h.ev('pointermove',8,360,100);const cancelView=h.view();h.ev('pointercancel',8,360,100);h.ev('pointermove',8,420,100);check('pointercancel ends pan',!host.dataset.dragging&&document.documentElement.style.userSelect===''&&h.view().start===cancelView.start);h.ev('pointerup',8,420,100);
    /* pinch transitioning to one-finger pan */
    h.control.reset();h.ev('pointerdown',9,200,100);h.ev('pointerdown',10,400,100);h.ev('pointermove',9,100,100);h.ev('pointermove',10,500,100);const pinchSpan=h.span();h.ev('pointerup',10,500,100);const beforeRemain=h.view();h.ev('pointermove',9,160,100);const afterRemain=h.view();check('pinch to one-finger pan',Math.abs(pinchSpan-15*day)<2*3600000&&Math.abs(h.span()-pinchSpan)<1&&afterRemain.start<beforeRemain.start&&Math.abs(afterRemain.start-(beforeRemain.start-1.5*day))<3600000,JSON.stringify({pinchSpan,beforeRemain,afterRemain}));h.ev('pointerup',9,160,100);
    /* repeated zoom/pan stays finite and inside the domain */
    h.control.reset();let finite=true;for(let i=0;i<40;i++){h.control.zoomBy(i%2?1.2:.8);h.control.panBy((i%5-2)*3600000);const v=h.view();if(!Number.isFinite(v.start)||!Number.isFinite(v.end)||v.start<0||v.end>D+1||v.end<=v.start)finite=false;}check('repeated ops finite and clamped',finite);h.control.reset();
    /* bounds changes (live updates) do not reset the view */
    const liveH=mk();liveH.control.zoomBy(.5);const liveBefore=liveH.view();liveH.setFull({start:0,end:D+10*day});const liveAfter=liveH.view();check('live domain extension keeps view',liveBefore.start===liveAfter.start&&liveBefore.end===liveAfter.end&&liveAfter.end<D+10*day);liveH.ev('pointerdown',1,300,100);liveH.ev('pointermove',1,220,100);liveH.ev('pointerup',1,220,100);check('pan stays inside extended domain',liveH.view().end<=D+10*day&&liveH.view().start>=0);liveH.control.destroy();liveH.host.remove();
    /* viewport resize changes pixel mapping without invalid values */
    const resizeH=mk();resizeH.host.style.width='300px';resizeH.control.reset();resizeH.control.zoomBy(.5);const rv0=resizeH.view();resizeH.ev('pointerdown',1,150,100);resizeH.ev('pointermove',1,90,100);resizeH.ev('pointerup',1,90,100);const rv1=resizeH.view();resizeH.control.reset();resizeH.control.zoomBy(.5);const rv2=resizeH.view();resizeH.host.style.width='600px';resizeH.ev('pointerdown',2,300,100);resizeH.ev('pointermove',2,240,100);resizeH.ev('pointerup',2,240,100);const rv3=resizeH.view();check('resize pan proportional',Number.isFinite(rv3.start)&&Math.abs((rv1.start-rv0.start)-3*day)<2*3600000&&Math.abs((rv3.start-rv2.start)-1.5*day)<3600000,JSON.stringify({rv0,rv1,rv2,rv3}));resizeH.control.destroy();resizeH.host.remove();
    /* empty or invalid bounds never produce NaN */
    const bad=mk({full:{start:NaN,end:NaN}});bad.control.zoomBy(.5);bad.ev('pointerdown',1,100,100);bad.ev('pointerdown',2,200,100);bad.ev('pointermove',1,50,100);bad.ev('pointermove',2,250,100);bad.ev('pointerup',1,50,100);bad.ev('pointerup',2,250,100);const badView=bad.view();check('invalid bounds finite',Number.isFinite(badView.start)&&Number.isFinite(badView.end)&&!Number.isNaN(Number(host.dataset.zoomStart)));bad.control.destroy();bad.host.remove();
    /* cleanup during a gesture (popup close) releases capture, listeners and selection lock */
    const closeH=mk();closeH.control.zoomBy(.5);closeH.ev('pointerdown',1,300,100);closeH.ev('pointermove',1,240,100);check('gesture active before close',closeH.host.dataset.dragging==='1'&&document.documentElement.style.userSelect==='none');const closeCalls=closeH.calls(),closeView=closeH.current();closeH.control.destroy();check('destroy cleans state',!closeH.host.dataset.dragging&&!closeH.host.dataset.zoomed&&closeH.host.dataset.zoomStart===undefined&&!closeH.host.classList.contains('dc-chart-zoom-host')&&!closeH.host.previousElementSibling?.classList?.contains('dc-chart-zoom')&&document.documentElement.style.userSelect===''&&closeH.host._dcChartZoom===undefined);const afterWheel=closeH.ev('pointerdown',2,300,100);closeH.ev('pointermove',2,200,100);closeH.ev('pointerup',2,200,100);closeH.host.dispatchEvent(new WheelEvent('wheel',{deltaY:-1,ctrlKey:true,bubbles:true,cancelable:true}));check('destroy removes listeners',closeH.calls()===closeCalls&&closeH.current()===closeView&&!afterWheel.defaultPrevented);closeH.host.remove();
    /* the ignored gestures above could also come from the closed flag: every listener the chart put on its host is really taken off again */
    const heldHost=document.createElement('div'),held=[],kept=o=>typeof o==='boolean'?o:!!o?.capture;document.body.append(heldHost);
    heldHost.addEventListener=(t,f,o)=>{held.push([t,f,kept(o)]);EventTarget.prototype.addEventListener.call(heldHost,t,f,o);};
    heldHost.removeEventListener=(t,f,o)=>{const i=held.findIndex(x=>x[0]===t&&x[1]===f&&x[2]===kept(o));if(i>=0)held.splice(i,1);EventTarget.prototype.removeEventListener.call(heldHost,t,f,o);};
    const heldZoom=UI.mountChartZoom(heldHost,()=>({start:0,end:D}),()=>{},{});check('the chart listens on its host',['pointerdown','pointermove','pointerup','pointercancel','wheel','keydown'].every(t=>held.some(x=>x[0]===t)));heldZoom.destroy();check('destroy leaves no listener on the host',held.length===0,held.map(x=>x[0]).join(', '));heldHost.remove();
    /* gesture timing on a representative host */
    const benchH=mk();benchH.control.zoomBy(.5);const t0=performance.now();for(let i=0;i<200;i++){benchH.ev('pointerdown',1,300,100);benchH.ev('pointermove',1,300+((i%20)-10)*4,100);benchH.ev('pointerup',1,300,100);}const benchMs=performance.now()-t0;benchH.control.destroy();benchH.host.remove();
    host.remove();
    return {fails,benchMs};
  });
  assert.deepEqual(chartNav.fails,[],'Chart navigation gestures: '+chartNav.fails.join('; '));
  const costNav=await page.evaluate(async()=>{
    const UI=window.__DEEPAL_COMPANION_UI,{energyChartMarkup,bindEnergyChartZoom}=await import('/deepal_companion/frontend/companion-cost-design.js'),graph=document.createElement('div');graph.style.cssText='position:fixed;left:10px;top:240px;width:700px;z-index:99999';document.body.append(graph);const ha=UI.format(window.testHass),panel={t:(k,...a)=>k.replace(/\{(\d+)\}/g,(_,i)=>a[i]),costGraph:graph,_hass:window.testHass,sessionFormat:()=>({number:{format:String},money:{format:String},date:{format:ha.date},time:{format:ha.hm}})};graph.innerHTML=energyChartMarkup(panel,{}, {period:30,end:Date.now()});bindEnergyChartZoom(panel);const plot=graph.querySelector('.energy-plot'),count=()=>plot.querySelectorAll('.energy-col').length,rect=plot.getBoundingClientRect();const ev=(type,id,x,extra={})=>{const e=new PointerEvent(type,{pointerId:id,pointerType:'touch',clientX:rect.left+x,clientY:rect.top+60,bubbles:true,cancelable:true,button:0,buttons:type==='pointerup'?0:1,...extra});plot.dispatchEvent(e);return e;};
    const full=count();plot.dispatchEvent(new WheelEvent('wheel',{deltaY:-1,ctrlKey:true,clientX:rect.left+rect.width/2,bubbles:true,cancelable:true}));const zoomedCount=count(),zoomStart=Number(plot.dataset.zoomStart),zoomEnd=Number(plot.dataset.zoomEnd),zoomedAttr=plot.dataset.zoomed,touchAction=getComputedStyle(plot).touchAction;
    const down=ev('pointerdown',1,200);const move=ev('pointermove',1,280);const draggingAttr=plot.dataset.dragging;const pannedStart=Number(plot.dataset.zoomStart),pannedEnd=Number(plot.dataset.zoomEnd);ev('pointerup',1,280);
    graph.querySelector('[data-chart-zoom=reset]').click();const restored=count();graph.remove();
    return {full,zoomedCount,zoomStart,zoomEnd,zoomedAttr,touchAction,pannedStart,pannedEnd,draggingAttr,movePrevented:move.defaultPrevented,restored};
  });
  assert.equal(costNav.touchAction,'pan-y');assert.equal(costNav.zoomedAttr,'1');assert(costNav.zoomedCount<costNav.full,'Cost chart zoom narrows the visible columns');assert(costNav.pannedStart<costNav.zoomStart,'Dragging right moves the costs chart to earlier days');assert(Math.abs((costNav.pannedEnd-costNav.pannedStart)-(costNav.zoomEnd-costNav.zoomStart))<1,'Panning keeps the zoomed span');assert.equal(costNav.draggingAttr,'1');assert.equal(costNav.restored,costNav.full,'Reset restores every costs column');
  const curveNav=await page.evaluate(async()=>{
    const UI=window.__DEEPAL_COMPANION_UI,module=await import('/deepal_companion/frontend/charging-curve.js'),wrap=document.createElement('div');wrap.style.cssText='position:fixed;left:10px;top:300px;width:600px;z-index:99999';document.body.append(wrap);const end=Date.now(),start=end-3600000,chart=module.mountArchivedCurve(wrap,window.testHass,{start,end,mode:'AC',series:{ac:[{lu:start/1000,s:'8'},{lu:(start+600000)/1000,s:'10'},{lu:(start+1200000)/1000,s:'12'},{lu:(start+1800000)/1000,s:'16'},{lu:(start+2700000)/1000,s:'0'},{lu:end/1000,s:'0'}],dc:[],battery:[{lu:start/1000,s:'40'},{lu:(start+1200000)/1000,s:'50'},{lu:(start+2400000)/1000,s:'65'},{lu:end/1000,s:'80'}]}},{}),block=wrap.querySelector('.charging-curve-block'),plot=block.querySelector('.curve-plot'),svg=block.querySelector('.curve-chart'),readout=block.querySelector('.curve-reading');const pbox=plot.getBoundingClientRect(),sbox=svg.getBoundingClientRect();
    const send=(target,type,id,x,y,extra={})=>{const e=new PointerEvent(type,{pointerId:id,pointerType:extra.pointerType||'touch',clientX:x,clientY:y,bubbles:true,cancelable:true,button:0,buttons:type==='pointerup'||type==='pointercancel'?0:1,...extra});target.dispatchEvent(e);return e;};
    const info=()=>({start:Number(svg.dataset.start),end:Number(svg.dataset.end),span:Number(svg.dataset.end)-Number(svg.dataset.start)});const initial=info();
    send(svg,'pointermove',99,sbox.left+sbox.width/2,sbox.top+sbox.height/2,{pointerType:'mouse',buttons:0});const hoverAtTime={hidden:readout.hidden,time:readout.dataset.time};const hoverVisible=!readout.hidden&&readout.dataset.time!==undefined;send(svg,'pointerleave',99,sbox.left+sbox.width/2,sbox.top+sbox.height/2,{pointerType:'mouse',buttons:0});const hoverHidden=readout.hidden;
    send(plot,'pointerdown',1,pbox.left+200,pbox.top+pbox.height/2);send(plot,'pointerdown',2,pbox.left+300,pbox.top+pbox.height/2);send(plot,'pointermove',1,pbox.left+100,pbox.top+pbox.height/2);send(plot,'pointermove',2,pbox.left+400,pbox.top+pbox.height/2);const pinched=info();send(plot,'pointerup',1,pbox.left+100,pbox.top+pbox.height/2);send(plot,'pointerup',2,pbox.left+400,pbox.top+pbox.height/2);const zoomedAttr=plot.dataset.zoomed,touchAction=getComputedStyle(plot).touchAction,cursor=getComputedStyle(svg).cursor;
    send(svg,'pointerdown',10,sbox.left+sbox.width/2,sbox.top+sbox.height/2);const tipBeforePan=!readout.hidden;const move=send(plot,'pointermove',10,sbox.left+sbox.width/2+80,sbox.top+sbox.height/2);const panned=info(),hiddenDuringPan=readout.hidden;send(plot,'pointerup',10,sbox.left+sbox.width/2+80,sbox.top+sbox.height/2);const hiddenAfterPan=readout.hidden;
    send(svg,'pointerdown',11,sbox.left+sbox.width*.6,sbox.top+sbox.height/2);const tapVisible=!readout.hidden,tapTime=Number(readout.dataset.time),tapAmps=Number(readout.dataset.amps);const tapInside=tapTime>=panned.start&&tapTime<=panned.end&&Number.isFinite(tapAmps);send(svg,'pointerup',11,sbox.left+sbox.width*.6,sbox.top+sbox.height/2);
    send(plot,'pointerdown',12,pbox.left+300,pbox.top+pbox.height/2);send(plot,'pointermove',12,pbox.left+230,pbox.top+pbox.height/2);send(plot,'pointercancel',12,pbox.left+230,pbox.top+pbox.height/2);const cancelClean=!plot.dataset.dragging&&document.documentElement.style.userSelect==='';
    svg.focus();const beforeKey=info();const shiftKey=new KeyboardEvent('keydown',{key:'ArrowRight',shiftKey:true,bubbles:true,cancelable:true});svg.dispatchEvent(shiftKey);const afterKey=info();const beforePlain=info();const plainKey=new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true});svg.dispatchEvent(plainKey);const afterPlain=info();const plainSelected=!readout.hidden;
    block.querySelector('[data-chart-zoom=reset]').click();const restored=info();
    chart.destroy();const removed=!wrap.querySelector('.charging-curve-block')&&document.documentElement.style.userSelect==='';
    const gapWrap=document.createElement('div');gapWrap.style.cssText='position:fixed;left:10px;top:300px;width:600px';document.body.append(gapWrap);const gapChart=module.mountArchivedCurve(gapWrap,window.testHass,{start,end,mode:'AC',series:{ac:[{lu:start/1000,s:'8'},{lu:(start+600000)/1000,s:'8'},{lu:(start+2400000)/1000,s:'8'},{lu:end/1000,s:'0'}],dc:[],battery:[{lu:start/1000,s:'40'},{lu:end/1000,s:'80'}]}},{});const gapDrawn=!!gapWrap.querySelector('.curve-missing');gapChart.destroy();gapWrap.remove();
    const emptyWrap=document.createElement('div');emptyWrap.style.cssText='position:fixed;left:10px;top:300px;width:600px';document.body.append(emptyWrap);const emptyChart=module.mountArchivedCurve(emptyWrap,window.testHass,{start,end,mode:'AC',series:{ac:[],dc:[],battery:[]}},{});const emptyMessage=!!emptyWrap.querySelector('.curve-message')&&!emptyWrap.querySelector('.charging-curve-block .dc-chart-zoom');emptyChart.destroy();emptyWrap.remove();
    wrap.remove();
    return {initial,pinched,zoomedAttr,touchAction,cursor,hoverVisible,hoverHidden,tapTime,tapAmps,hoverReadout:{hidden:readout.hidden,time:readout.dataset.time,text:readout.textContent},hoverAtTime,svgBox:{w:sbox.width,h:sbox.height},tipBeforePan,movePrevented:move.defaultPrevented,panned,hiddenDuringPan,hiddenAfterPan,tapVisible,tapInside,cancelClean,shiftPrevented:shiftKey.defaultPrevented,plainPrevented:plainKey.defaultPrevented,beforeKey,afterKey,beforePlain,afterPlain,plainSelected,restored,gapDrawn,emptyMessage,removed,readoutText:readout.textContent};
  });
  assert.equal(curveNav.touchAction,'pan-y');assert.equal(curveNav.hoverVisible,true,'Mouse hover shows the curve reading '+JSON.stringify({at:curveNav.hoverAtTime,hover:curveNav.hoverReadout,box:curveNav.svgBox,hidden:curveNav.hoverHidden}));assert.equal(curveNav.hoverHidden,true,'Leaving the curve hides the reading');
  assert.equal(curveNav.zoomedAttr,'1');assert.equal(curveNav.cursor,'grab');assert(curveNav.pinched.span<curveNav.initial.span*.6&&curveNav.pinched.start>=curveNav.initial.start&&curveNav.pinched.end<=curveNav.initial.end,'Archived curve pinch zoom stays inside the recorded domain');
  assert.equal(curveNav.tipBeforePan,true,'Pointer down on the curve shows the reading');assert.equal(curveNav.movePrevented,true,'Horizontal pan owns the pointer move');assert(curveNav.panned.start<curveNav.pinched.start,'Dragging right pans to earlier readings');assert(Math.abs(curveNav.panned.span-curveNav.pinched.span)<2,'Panning keeps the zoomed span');assert.equal(curveNav.hiddenDuringPan,true,'Reading hides during pan');assert.equal(curveNav.hiddenAfterPan,true,'No stale reading remains after pan');
  assert.equal(curveNav.tapVisible,true,'Tap after pan shows the reading');assert.equal(curveNav.tapInside,true,'Reading belongs to the visible domain '+JSON.stringify({tapTime:curveNav.tapTime,tapAmps:curveNav.tapAmps,panned:curveNav.panned,initial:curveNav.initial,pinched:curveNav.pinched}));assert.equal(curveNav.cancelClean,true,'Pointer cancel cleans drag state');
  assert.equal(curveNav.shiftPrevented,true,'Shift+Arrow pans the zoomed curve');assert(curveNav.afterKey.start>curveNav.beforeKey.start,'Shift+ArrowRight pans later');assert.equal(curveNav.afterPlain.start,curveNav.beforePlain.start,'Plain ArrowLeft does not pan');assert.equal(curveNav.plainSelected,true,'Plain ArrowLeft keeps point inspection');
  assert.equal(curveNav.restored.span,curveNav.initial.span,'Curve reset restores the recorded domain');assert.equal(curveNav.removed,true,'Destroy removes the curve and releases selection state');assert.equal(curveNav.gapDrawn,true,'Historical gaps still draw during navigation coverage');assert.equal(curveNav.emptyMessage,true,'Empty archived curve keeps its message and adds no zoom controls');
  const touchNav=await page.evaluate(()=>{const UI=window.__DEEPAL_COMPANION_UI,day=86400000,outer=document.createElement('div');outer.id='navTouchOuter';outer.style.cssText='position:fixed;left:10px;top:420px;width:320px;height:120px;overflow-y:auto;z-index:99999;background:#000';const spacer=document.createElement('div');spacer.style.height='420px';const host=document.createElement('div');host.id='navTouchHost';host.style.cssText='width:300px;height:100px;background:#222';outer.append(host,spacer);document.body.append(outer);const state={range:undefined,calls:0};const control=UI.mountChartZoom(host,()=>({start:0,end:30*day}),range=>{state.range=range;state.calls++;},{minSpan:3600000});window.__navTouch={outer,host,control,state,log:[]};for(const type of ['pointerdown','pointermove','pointercancel','scroll'])outer.addEventListener(type,e=>window.__navTouch.log.push(type+' '+(type==='scroll'?Math.round(outer.scrollTop):(e.target.id||'below the chart'))),true);const r=host.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};});
  const cdp=await page.context().newCDPSession(page);
  const swipe=async(points,type='touchStart')=>{await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});};
  const touchSeq=async(x1,y1,x2,y2,steps=4)=>{await swipe([{x:x1,y:y1,id:1}]);for(let i=1;i<=steps;i++){await swipe([{x:x1+(x2-x1)*i/steps,y:y1+(y2-y1)*i/steps,id:1}],'touchMove');}await swipe([],'touchEnd');};
  /* A scroll may still be running on after the finger has left. The next finger may land only when the list is back at the top and
     stays there, otherwise it touches the space below the chart. */
  const backToTop=async()=>{const rest=await page.evaluate(async({x,y})=>{const {outer,host,log}=window.__navTouch;let still=0;for(let n=0;still<8&&n<180;n++){if(outer.scrollTop){outer.scrollTop=0;still=0;}else still++;await new Promise(requestAnimationFrame);}const ready=still>=8&&host.contains(document.elementFromPoint(x,y));log.length=0;return ready;},touchNav);assert.equal(rest,true,'The chart is at rest under the finger');};
  await swipe([{x:touchNav.x,y:touchNav.y,id:1}]);await swipe([{x:touchNav.x,y:touchNav.y-40,id:1}],'touchMove');await swipe([{x:touchNav.x,y:touchNav.y-70,id:1}],'touchMove');await swipe([],'touchEnd');await page.waitForTimeout(80);
  const scrollAt1x=await page.evaluate(()=>({top:document.getElementById('navTouchOuter').scrollTop,calls:window.__navTouch.state.calls,range:window.__navTouch.state.range??null}));
  assert(scrollAt1x.top>0,'Vertical touch scrolling works at normal zoom');assert.equal(scrollAt1x.calls,0);assert.equal(scrollAt1x.range,null);
  await backToTop();await page.evaluate(()=>window.__navTouch.control.zoomBy(.5));
  const zoomedBefore=await page.evaluate(()=>{const s=window.__navTouch.state;return {start:s.range.start,end:s.range.end,calls:s.calls};});
  await touchSeq(touchNav.x,touchNav.y,touchNav.x,touchNav.y-60);await page.waitForTimeout(80);
  const scrollZoomed=await page.evaluate(()=>{const s=window.__navTouch.state;return {top:document.getElementById('navTouchOuter').scrollTop,start:s.range.start,end:s.range.end,calls:s.calls};});
  assert(scrollZoomed.top>0,'Vertical touch scrolling works while zoomed');assert.equal(scrollZoomed.start,zoomedBefore.start,'Vertical scroll does not pan the zoomed chart');assert.equal(scrollZoomed.end,zoomedBefore.end);
  await backToTop();
  await touchSeq(touchNav.x-50,touchNav.y,touchNav.x+50,touchNav.y);await page.waitForTimeout(80);
  const panTouch=await page.evaluate(()=>{const s=window.__navTouch.state;return {start:s.range.start,end:s.range.end,calls:s.calls,dragging:window.__navTouch.host.dataset.dragging,log:window.__navTouch.log.join(', ')};});
  assert(panTouch.start<zoomedBefore.start,'One-finger touch drag pans the zoomed chart ('+panTouch.log+')');assert(Math.abs((panTouch.end-panTouch.start)-(zoomedBefore.end-zoomedBefore.start))<2);assert.equal(panTouch.dragging,undefined);
  await page.evaluate(()=>window.__navTouch.control.reset());const callsBefore1x=await page.evaluate(()=>window.__navTouch.state.calls);
  await touchSeq(touchNav.x-50,touchNav.y,touchNav.x+50,touchNav.y);await page.waitForTimeout(80);
  const horizontalAt1x=await page.evaluate(()=>({range:window.__navTouch.state.range??null,calls:window.__navTouch.state.calls}));
  assert.equal(horizontalAt1x.range,null,'Horizontal touch at 1x creates no pan offset');assert.equal(horizontalAt1x.calls,callsBefore1x);
  await page.evaluate(()=>window.__navTouch.control.zoomBy(.5));await swipe([{x:touchNav.x,y:touchNav.y,id:1}]);await swipe([{x:touchNav.x+40,y:touchNav.y,id:1}],'touchMove');await swipe([],'touchCancel');await page.waitForTimeout(60);
  const cancelledTouch=await page.evaluate(()=>({dragging:window.__navTouch.host.dataset.dragging,lock:document.documentElement.style.userSelect}));
  assert.equal(cancelledTouch.dragging,undefined,'Touch cancel releases drag state');assert.equal(cancelledTouch.lock,'');
  await cdp.detach();await page.evaluate(()=>{window.__navTouch.control.destroy();document.getElementById('navTouchOuter').remove();});
  const actions=await page.evaluate(()=>{
    const UI=window.__DEEPAL_COMPANION_UI,widget=document.createElement(UI.settingsTag),legacy={entity:'sensor.legacy',label:'Legacy',icon:'info'};widget.hass=window.testHass;widget.mode='app';widget.cfg=UI.normalize({info_custom:[legacy]});widget.onPatch=patch=>widget.cfg={...widget.cfg,...patch};document.body.append(widget);widget._setTab('layout');
    Object.assign(widget._form,{entity:'binary_sensor.custom_action_test',label:'Charger',icon:'poweron',tap:'toggle',target:'switch.test_charger',path:''});widget._render();widget.shadowRoot.querySelector('[data-add=info_custom]').click();const saved=structuredClone(widget.cfg.info_custom[1]),untouched=JSON.stringify(widget.cfg.info_custom[0])===JSON.stringify(legacy);
    const select=widget.shadowRoot.querySelector('[data-custom-action="info_custom|1"][data-action-field=tap]');select.value='none';select.dispatchEvent(new Event('change',{bubbles:true}));const edited=widget.cfg.info_custom[1].tap_action.action;
    const icons=['poweron','poweroff','wallbox','solar','garage','trip','pin','timer','wifi','shield'];const available=icons.every(name=>widget.shadowRoot.querySelector('[data-icon="'+name+'"]'));widget.remove();
    const card=document.getElementById('mobile'),before=card._c.info_custom;card._c.info_custom=[{...saved,hold_action:{action:'toggle'}}];card._force();const tile=card.shadowRoot.querySelector('.tile[data-ent="binary_sensor.custom_action_test"]');let info;const listener=event=>info=event.detail.entityId;card.addEventListener('hass-more-info',listener);card._tap(tile);card._hold(tile);card.removeEventListener('hass-more-info',listener);card._c.info_custom=before;card._force();return {saved,untouched,edited,available,info,service:window.serviceCalls.at(-1)};
  });
  assert.equal(actions.saved.tap_action.action,'toggle');assert.equal(actions.saved.tap_action.entity,'switch.test_charger');assert(actions.untouched&&actions.available);assert.equal(actions.edited,'none');assert.equal(actions.info,'binary_sensor.custom_action_test');assert.deepEqual(actions.service,['homeassistant','toggle',{entity_id:'switch.test_charger'}]);
  const approval=await page.evaluate(async()=>{
    const UI=window.__DEEPAL_COMPANION_UI,widget=document.createElement(UI.settingsTag);widget.hass=window.testHass;widget.mode='app';widget.cfg=UI.normalize({});widget.onPatch=patch=>widget.cfg={...widget.cfg,...patch};document.body.append(widget);widget._setTab('layout');Object.assign(widget._form,{entity:'binary_sensor.approval_test',label:'Test',icon:'poweron',tap:'toggle',target:'switch.test_charger',confirm:true});widget._render();widget.shadowRoot.querySelector('[data-add=info_custom]').click();const cfg=structuredClone(widget.cfg.info_custom[0].tap_action),details=widget.shadowRoot.querySelector('[data-action-editor="info_custom|binary_sensor.approval_test"]'),collapsed=!details.open,pathHidden=details.querySelector('[data-path-options]').hidden;const positions=()=>[...details.closest('.custom-entity').querySelector('.custom-entity-header').children].map(node=>{const r=node.getBoundingClientRect();return [r.x,r.y,r.width,r.height];});let stable=true;for(const width of [720,360]){widget.style.width=width+'px';details.open=false;const before=positions();details.open=true;const after=positions();stable&&=before.every((r,i)=>r.every((v,j)=>Math.abs(v-after[i][j])<.1));}details.open=true;await new Promise(resolve=>setTimeout(resolve,0));const checkbox=details.querySelector('[data-action-field=confirm]');checkbox.checked=false;checkbox.dispatchEvent(new Event('change',{bubbles:true}));const editPreserved=widget.shadowRoot.querySelector('[data-action-editor="info_custom|binary_sensor.approval_test"]').open&&widget.cfg.info_custom[0].tap_action.confirmation!==true;widget.remove();
    /* The approval is re-checked against the target entity: the fixture must provide an available target (switch.test_charger). */
    window.testHass.states['switch.test_charger']={entity_id:'switch.test_charger',state:'off',attributes:{friendly_name:'Test charger'},last_changed:new Date().toISOString(),last_updated:new Date().toISOString()};
    const card=document.getElementById('mobile'),before=window.serviceCalls.length;card._act(cfg,'binary_sensor.approval_test');const asked=!!card._confirm&&window.serviceCalls.length===before;card.shadowRoot.querySelector('.lksw [data-close]').click();const cancelled=window.serviceCalls.length===before;card._act(cfg,'binary_sensor.approval_test');card.shadowRoot.querySelector('[data-sheet=yes]').click();return {saved:cfg.confirmation,collapsed,pathHidden,editPreserved,stable,asked,cancelled,sent:window.serviceCalls.length-before,closed:!card._confirm};
  });
  assert.deepEqual(approval,{saved:true,collapsed:true,pathHidden:true,editPreserved:true,stable:true,asked:true,cancelled:true,sent:1,closed:true},'Custom actions must stay collapsed and execute exactly once after approval');
  /* Approval guards: Escape and a double approval, a missing target, and a target that became unavailable after the question was asked. */
  const guards=await page.evaluate(async()=>{
    const card=document.getElementById('mobile'),cfg={action:'toggle',entity:'switch.test_charger',confirmation:true},calls=()=>window.serviceCalls.length,tick=()=>new Promise(r=>setTimeout(r,0));
    const out={};let n=calls();
    card._act(cfg,'binary_sensor.approval_test');await tick();card._closeTop();await tick();out.escape=calls()-n;out.escapeClosed=!card._confirm;
    n=calls();card._act(cfg,'binary_sensor.approval_test');await tick();const yes=card.shadowRoot.querySelector('[data-sheet=yes]');yes.click();yes.click();card.shadowRoot.querySelector('[data-sheet=yes]')?.click();await tick();out.double=calls()-n;
    n=calls();card._act({...cfg,entity:'switch.missing_target'},'binary_sensor.approval_test');await tick();const off=card.shadowRoot.querySelector('[data-sheet=yes]');out.missingDisabled=!!off?.disabled;off?.click();await tick();out.missing=calls()-n;card._closeTop();
    n=calls();card._act(cfg,'binary_sensor.approval_test');await tick();window.testHass.states['switch.test_charger']={...window.testHass.states['switch.test_charger'],state:'unavailable'};card.shadowRoot.querySelector('[data-sheet=yes]').click();await tick();out.late=calls()-n;
    window.testHass.states['switch.test_charger']={...window.testHass.states['switch.test_charger'],state:'off'};card._closeTop();
    return out;
  });
  assert.deepEqual(guards,{escape:0,escapeClosed:true,double:1,missingDisabled:true,missing:0,late:0},'Escape and a missing or newly unavailable target execute nothing; a double approval executes once');
  const fuel=await page.evaluate(()=>{const t=Date.UTC(2026,0,1,12),raw={batt:[[t,50],[t+3600000,49]],odo:[[t,100],[t+3600000,110]],pow:[[t,'on'],[t+3600000,'off']],ac:[],dc:[],fuel:[[t,50],[t+3540000,48]],volume:[[t,25],[t+600000,0],[t+660000,25],[t+3540000,24]]},model=window.__DEEPAL_COMPANION_ENERGY.model;const measured=model(raw,t+3600000,18.4,Date.UTC(2026,0,1),1,true,'UTC'),missing=model({...raw,volume:[]},t+3600000,18.4,Date.UTC(2026,0,1),1,true,'UTC');return {litres:measured.days[0].fuel,missing:missing.fuelUsed};});
  assert.equal(fuel.litres,1,'Fuel usage comes from volume decreases, ignoring a transient zero');assert.equal(fuel.missing,false,'Fuel percentages alone must not invent litres');
  /* a fuel volume sensor without a unit (or "lt") is litres, as the backend reads it: its drops give L/100 km in Per day;
     a lone 0 between equal readings, however long, is a glitch and never consumption */
  const unitless=await page.evaluate(()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,t=Date.UTC(2026,0,1,12),fmt=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}});
    const raw={batt:[[t,50],[t+3600000,49]],odo:[[t,100],[t+3600000,110]],pow:[[t,'on'],[t+3600000,'off']],ac:[],dc:[],fuel:[[t,50],[t+3540000,48]],volume:[[t-9e6,25],[t-5e6,0],[t,25],[t+3540000,24]]};
    const units=[undefined,'','L','lt','Ltr',' liters ','gal','%'].map(EN.litreUnit);
    const m=EN.model(raw,t+3600000,18.4,Date.UTC(2026,0,1),1,true,'UTC'),f=(n,d)=>new Intl.NumberFormat('en',{maximumFractionDigits:d,minimumFractionDigits:d}).format(n);
    const host=document.createElement('div');host.innerHTML=EN.perDayTable({...m,now:t+3600000},{lang:'en',fmt,now:t+3600000,hasFuel:true},f,()=>'d');
    return {units,fuel:m.days[0].fuel,used:m.fuelUsed,cell:[...host.querySelectorAll('.en-dxf')].map(b=>b.textContent).join('|'),unit:host.querySelector('.en-pd-u span').textContent,col:host.querySelectorAll('[data-ensort=fuel]').length};
  });
  assert.deepEqual(unitless.units,[true,true,true,true,true,true,false,false],'litre spellings match refuel.py LITRE_UNITS');
  assert.equal(unitless.fuel,1,'a long lone 0 is a glitch: only the real 1 L drop counts');assert.equal(unitless.used,true);
  assert.equal(unitless.cell,'Fuel consumed 1.0 L','card: litres only, never a daily L/100 km');assert.equal(unitless.col,0,'no permanent petrol column');
  /* litres always: before the first real litre reading the fuel level x tank (51 L) stands in; from it on only real litres count */
  const lit=await page.evaluate(()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,t=Date.UTC(2026,0,1,12),h=36e5,fmt=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}});
    const f=(n,d)=>new Intl.NumberFormat('en',{maximumFractionDigits:d,minimumFractionDigits:d}).format(n);
    const base={batt:[[t,50],[t+h,49]],odo:[[t,100],[t+h,110]],pow:[[t,'on'],[t+h,'off']],ac:[],dc:[],fuel:[[t-h,100],[t+h/2,88],[t+h*0.9,88],[t+2*h,88]],volume:[]};
    const run=(r,cfg)=>{EN.fuelLitres(r,cfg||{});const m=EN.model(r,t+2*h,18.4,Date.UTC(2026,0,1),1,true,'UTC'),host=document.createElement('div');host.innerHTML=EN.perDayTable({...m,now:t+2*h},{lang:'en',fmt,now:t+2*h,hasFuel:true},f,()=>'d');return {l:m.days[0].fuel,cell:[...host.querySelectorAll('.en-dxf')].map(b=>b.textContent).join('|'),dot:!!host.querySelector('.en-fdot')};};
    const a=run(JSON.parse(JSON.stringify(base)));
    const a2=run(JSON.parse(JSON.stringify(base)),{fuel_tank_l:'60'});
    /* mixed: level-derived until t+h*0.2, real litres (a different scale, 25 -> 24) from t+h*0.2 on; the join (derived 51 -> real 25) must not count */
    const mx=JSON.parse(JSON.stringify(base));mx.fuel=[[t-h,100],[t,100],[t+h*0.1,94],[t+h*0.15,94],[t+h/2,88],[t+2*h,88]];mx.volume=[[t+h*0.2,25],[t+h*0.9,24]];
    const b=run(mx);
    const real=run({...JSON.parse(JSON.stringify(base)),volume:[[t,25],[t+h*0.9,24]]});
    const flat=run({...JSON.parse(JSON.stringify(base)),fuel:[[t-h,100],[t+h/2,100],[t+2*h,100]]});
    /* a week before the litre sensor's first reading: history holds one 'unknown' row, the level still gives the litres */
    const unk=run({...JSON.parse(JSON.stringify(base)),volume:[[t-h,'unknown']]});
    return {a,a2,b,real,flat,unk,join:mx.volumeJoin===t+h*0.2};
  });
  assert.equal(lit.a.cell,'Fuel consumed 6.1 L','no litre readings, level 100 -> 88 % of 51 L: 6.1 L, in litres and never %');assert(!/%/.test(lit.a.cell));assert.equal(lit.a.dot,true);
  assert(Math.abs(lit.a.l-6.12)<1e-6);assert(Math.abs(lit.a2.l-7.2)<1e-6,'the tank setting is used when 20..120');
  assert(Math.abs(lit.unk.l-6.12)<1e-6,'an unknown-only litre row falls back to the fuel level');
  assert(lit.join);assert(Math.abs(lit.b.l-(3.06+1))<1e-6,'mixed: derived part (100 -> 94 % = 3.06 L) plus the real 1 L; the join adds nothing');
  assert.equal(lit.real.cell,'Fuel consumed 1.0 L','real litres only');assert.equal(lit.flat.cell,'','flat level: nothing');
  const loader=await page.evaluate(()=>{const UI=window.__DEEPAL_COMPANION_UI,host=document.createElement('div');host.className='enpanel';host.innerHTML='<style>'+UI.loaderCss+window.__DEEPAL_COMPANION_ENERGY.styles+'</style>'+UI.loaderHtml('bolt');document.body.append(host);const ring=host.querySelector('.ring'),arc=host.querySelector('.arc'),icon=ring.querySelector('.i'),r=ring.getBoundingClientRect(),a=arc.getBoundingClientRect(),i=icon.getBoundingClientRect();const result={ring:r.width,arc:a.width,animations:host.getAnimations({subtree:true}).length,pulse:getComputedStyle(ring,'::before').content,centred:Math.abs((i.x+i.width/2)-(r.x+r.width/2))<1&&Math.abs((i.y+i.height/2)-(r.y+r.height/2))<1,stroked:getComputedStyle(icon).fill==='none'&&getComputedStyle(icon).strokeWidth!=='0px'};host.remove();return result;});
  assert(Math.abs(loader.ring-95.2)<.1);assert.equal(loader.ring,loader.arc);assert.equal(loader.animations,2,'The arc spins and the icon pulses');assert.equal(loader.pulse,'none');assert(loader.centred,'Shared loader icon and arc stay centred in Energy sheets');assert(loader.stroked,'The loader icon is drawn as an outline even without the card stylesheet');
  const chartColors=await page.evaluate(()=>{const host=document.createElement('div');host.className='enpanel';host.innerHTML='<style>'+window.__DEEPAL_COMPANION_ENERGY.styles+'</style><svg><path stroke="var(--energy-charge)"/></svg>';document.body.append(host);const read=scheme=>{host.style.colorScheme=scheme;return getComputedStyle(host.querySelector('path')).stroke;};const result={light:read('light'),dark:read('dark')};host.remove();return result;});
  assert.equal(chartColors.light,'rgb(52, 211, 153)','Charge colour follows the theme accent (default green) in both schemes');assert.equal(chartColors.dark,'rgb(52, 211, 153)');
  const kwhColour=await page.evaluate(()=>{const host=document.createElement('div');host.className='enpanel';host.style.setProperty('--ds-ac','0,145,255');host.innerHTML='<style>'+window.__DEEPAL_COMPANION_ENERGY.styles+'</style><div class="en-tot"><div><b class="ok">9.9 kWh</b></div></div><div class="en-tb"><span class="ok">5.9</span></div>';document.body.append(host);const r={total:getComputedStyle(host.querySelector('.en-tot b')).color,row:getComputedStyle(host.querySelector('.en-tb .ok')).color};host.remove();return r;});
  assert.deepEqual(kwhColour,{total:'rgb(0, 145, 255)',row:'rgb(0, 145, 255)'},'Charged kWh values follow the chosen theme colour, not the fixed status green');
  const nativeHeight=await page.evaluate(async()=>{
    const {alignNavigationField}=await import('/deepal_companion/frontend/companion-live.js');
    const host=document.createElement('div');host.style.setProperty('--notification-navigation-height','72px');host.attachShadow({mode:'open'}).innerHTML='<ha-delayed-navigation-test></ha-delayed-navigation-test>';document.body.append(host);
    setTimeout(()=>customElements.define('ha-delayed-navigation-test',class extends HTMLElement{constructor(){super();this.attachShadow({mode:'open'}).innerHTML='<ha-picker-field></ha-picker-field>';}}),20);
    await alignNavigationField(host);const field=host.shadowRoot.querySelector('ha-delayed-navigation-test').shadowRoot.querySelector('ha-picker-field').shadowRoot.querySelector('.field');const height=field.getBoundingClientRect().height;host.remove();return height;
  });
  assert.equal(nativeHeight,72,'Navigation field must wait for native components and use the full reference height');
  const connection=await page.evaluate(()=>{const card=document.getElementById('mobile'),id=card._id('binary_sensor.cloud_connection'),before=card._hass.states[id];card._hass.states[id]={...before,state:'off'};card._force();const message=card.shadowRoot.querySelector('.connection-banner')?.textContent;card._hass.states[id]=before;card._force();return {message,cleared:!card.shadowRoot.querySelector('.connection-banner')};});
  assert(connection.message?.includes('Deepal Alternative API')&&connection.message.includes('Vehicle'),'Offline banner must explain connection and prefix checks');assert(connection.cleared,'Connection warning clears when the API reconnects');
  /* a short break leaves the entities without a value: that is "Offline"; "Vehicle not found" is only for a prefix without entities */
  const found=await page.evaluate(()=>{const card=document.getElementById('mobile'),ids=['binary_sensor.cloud_connection','lock.doors'].map(k=>card._id(k)),before=ids.map(id=>card._hass.states[id]),out={},read=()=>card._status(card._vehicle()).text;
    for(const v of ['unavailable','unknown']){ids.forEach((id,i)=>{card._hass.states[id]={...before[i],state:v};});out[v]=read();}
    ids.forEach(id=>{delete card._hass.states[id];});out.absent=read();ids.forEach((id,i)=>{card._hass.states[id]=before[i];});card._force();return out;});
  assert.deepEqual([found.unavailable==='Vehicle not found',found.unknown==='Vehicle not found',found.absent],[false,false,'Vehicle not found'],'Vehicle not found only without entities '+JSON.stringify(found));
  const calendar=await page.evaluate(()=>{
    const f=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en',time_zone:'server',time_format:'24'},config:{time_zone:'America/New_York'}}),now=Date.UTC(2024,2,11,2);
    const model=window.__DEEPAL_COMPANION_ENERGY.model({batt:[],ac:[],dc:[],odo:[],pow:[],fuel:[]},now,18.4,f.dayStart(now,-1),2,true,f.timeZone);
    return {hour:f.hm(now),today:f.dayStart(now),days:model.days.map(d=>d.t),next:f.dayStart(now,1),local:window.__DEEPAL_COMPANION_UI.format({locale:{language:'en',time_zone:'local',time_format:'24'},config:{time_zone:'America/New_York'}}).hm(now)};
  });
  /* CC-16: Home Assistant's profile choice "server" uses the configured zone (DST included); "local" uses the device zone (Honolulu here). */
  assert.equal(calendar.hour,'22:00');assert.equal(calendar.local,'16:00','local follows the device zone');assert.equal(calendar.today,Date.UTC(2024,2,10,5));
  assert.deepEqual(calendar.days,[Date.UTC(2024,2,9,5),Date.UTC(2024,2,10,5)]);
  assert.equal(calendar.next-calendar.today,23*3600000,'Shared calendar formatter follows HA DST');
  const checks=await page.evaluate(()=>{
    const format=window.__DEEPAL_COMPANION_UI.format,hass={locale:{language:'en',time_format:'24',time_zone:'server'},config:{time_zone:'Europe/Athens'}},f=format(hass),fall=Date.UTC(2024,9,27,12);
    return {browser:Intl.DateTimeFormat().resolvedOptions().timeZone,winter:f.hm(Date.UTC(2024,0,15,12)),summer:f.hm(Date.UTC(2024,6,15,12)),fallHours:(f.dayStart(fall,1)-f.dayStart(fall))/3600000,missing:format({locale:{}}).hm(Date.now())};
  });
  assert.equal(checks.winter,'14:00');assert.equal(checks.summer,'15:00');assert.equal(checks.fallHours,25);assert.equal(checks.missing,'—');
  const zone=await page.evaluate(()=>Intl.DateTimeFormat().resolvedOptions().timeZone);
  const result=await page.evaluate(()=>{
    const energy=window.__DEEPAL_COMPANION_ENERGY;
    const march=Date.UTC(2024,2,11,16),start=energy.periodDayStart(-1,'America/New_York',march),today=energy.periodDayStart(0,'America/New_York',march);
    const local=energy.periodDayStart(0,undefined,march),expectedLocal=new Date(march);expectedLocal.setHours(0,0,0,0);
    return {start,today,local,expectedLocal:expectedLocal.getTime(),dayHours:(today-start)/3600000};
  });
  assert.notEqual(zone,'America/New_York','Regression needs browser and HA zones to differ');
  assert.equal(new Date(result.today).toISOString(),'2024-03-11T04:00:00.000Z');
  assert.equal(new Date(result.start).toISOString(),'2024-03-10T05:00:00.000Z');
  assert.equal(result.dayHours,23,'HA calendar days must follow DST');
  assert(Number.isNaN(result.local),'Missing HA timezone must not fall back to browser time');
  /* the browser never prices a charge: it shows the backend pricing of each session, and no price without it */
  const pricing=await page.evaluate(()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,r=EN.costResult;
    return {math:EN.costMath,free:r({pricing:{energy:4,cost:0,source:'battery',estimated:true}},true),paid:r({pricing:{energy:7,cost:3,source:'receipt',estimated:false,cost_estimated:false}},true),
      unset:r({pricing:{energy:null,cost:null,source:'unassigned'}},false),missing:r({s:0,e:1},true),unassigned:r({s:0,e:1},false),
      stale:r({pricing:{energy:4,cost:0},assignment:{profile:{id:'work',free:true}}},{profile:{id:'home',free:false,price:.3}}),
      same:r({pricing:{energy:4,cost:1.2},assignment:{total:null,profile:{price:.3,id:'home'}}},{profile:{id:'home',price:.3},total:null}),
      glitch:[[[1,25],[2,0],[3,0],[4,25],[5,24]],[[1,20],[2,0],[3,45]],[[1,25],[2,0]],[[1,0],[2,25]]].map(EN.dropZeroGlitch)};
  });
  assert.equal(pricing.math,undefined,'No browser cost calculation may remain');
  assert.equal(pricing.free.cost,0,'A backend cost of 0 stays Free');assert.equal(pricing.paid.cost,3);assert.equal(pricing.paid.estimated,false);
  /* a profile's price changed: the editor offers "Apply to past charges" from a date, asks first, and the backend re-prices */
  const reprice=await page.evaluate(async()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,calls=[],home={id:'home',name:'Home',price:.3,free:false,source:'battery',entity:'',efficiency:90},old={...home,price:null,free:true};
    const start=Date.UTC(2025,4,6,1,30),key=String(Math.round(start/1000)),stored={profiles:[home],sessions:{[key]:{start,capacity:18.4,profile:old,energy:null,total:null},'1':{start:1000,profile:old,energy:null,total:4}}};
    const card={_c:{prefix:'s05'},_hass:{user:{is_admin:true},locale:{language:'en'},config:{currency:'EUR',time_zone:'Pacific/Auckland'},states:{},
      callWS:async m=>m.type==='frontend/get_user_data'?{value:JSON.parse(JSON.stringify(stored))}:{},
      companionRequest:async(op,data)=>{calls.push([op,data]);if(op==='costs_reprice')stored.sessions[key].profile={...home};return op==='sessions'?[]:{updated:1};}}};
    const host=document.createElement('div');host.innerHTML='<div class="en-body"><div class="cct"></div></div>';document.body.append(host);
    const costs=new EN.ChargingCosts(card,host);await costs.ready;
    costs.noteRepriced([old],[home]);costs.model={chg:[],t0:0,now:1,costTimeline:{paint(){}}};costs.ctx={};costs.editor='profiles';costs.timeline(costs.model,costs.ctx);
    const box=host.querySelector('.cc-reprice'),out={offer:!!box,inForm:!!box?.closest('form'),date:box?.querySelector('[name=reprice_since]').value};
    box.querySelector('[data-cc="reprice"]').click();await new Promise(r=>setTimeout(r));
    out.ask=host.querySelector('.cc-reprice-confirm p')?.textContent;out.sentBeforeConfirm=calls.filter(c=>c[0]==='costs_reprice').length;
    const date=box.querySelector('[name=reprice_since]');date.value='2025-06-01';date.dispatchEvent(new Event('change',{bubbles:true}));out.closedOnDate=!host.querySelector('.cc-reprice-confirm');
    box.querySelector('[data-cc="reprice"]').click();await new Promise(r=>setTimeout(r));out.askLater=host.querySelector('.cc-reprice-confirm p')?.textContent;
    host.querySelector('[data-cc="reprice-cancel"]').click();date.value='2025-05-06';date.dispatchEvent(new Event('input',{bubbles:true}));box.querySelector('[data-cc="reprice"]').click();await new Promise(r=>setTimeout(r));
    host.querySelector('[data-cc="reprice-confirm"]').click();
    for(let i=0;i<50&&!host.querySelector('.cc-info[role=status]:not([hidden])');i++)await new Promise(r=>setTimeout(r,10));
    out.call=calls.find(c=>c[0]==='costs_reprice')?.[1];out.status=host.querySelector('[role=status]')?.textContent;out.offerAfter=!!host.querySelector('.cc-reprice');out.midnight=Date.UTC(2025,4,5,12);out.rate=costs.rate(0.123456);out.rateShort=costs.rate(0.3);host.remove();return out;
  });
  assert.equal(reprice.offer,true,'a changed price offers Apply to past charges');assert.equal(reprice.inForm,false,'the offer is not part of the profile form (no unsaved-change state)');
  assert.equal(reprice.date,'2025-05-06','the date starts at the first charge that still has the old price (a typed total is skipped)');
  assert.ok(/1 past charges/.test(reprice.ask),'asks first, with the count: '+reprice.ask);assert.equal(reprice.sentBeforeConfirm,0,'nothing is sent before confirming');
  assert.equal(reprice.closedOnDate,true,'changing the date closes the confirmation, so the confirmed count matches the request');assert.ok(/No past charges/.test(reprice.askLater),'a later date counts again: '+reprice.askLater);
  assert.equal(reprice.call.profile_id,'home');assert.equal(reprice.call.since,reprice.midnight,'from midnight of the chosen day in the Home Assistant time zone (not the browser zone)');
  assert.equal(reprice.rate,'0.123456 €/kWh','the whole saved tariff is shown, not cut to 3 decimals');assert.equal(reprice.rateShort,'0.30 €/kWh');assert.deepEqual(reprice.call.expected_profile,{id:'home',name:'Home',price:.3,free:false,source:'battery',entity:'',efficiency:90});
  assert.ok(/Updated 1 past charges/.test(reprice.status),'reports the backend count: '+reprice.status);assert.equal(reprice.offerAfter,false,'the offer closes once applied');
  assert.equal(pricing.stale.cost,null,'a just-changed assignment never shows the old backend price');assert.equal(pricing.stale.source,'pending');
  assert.equal(pricing.same.cost,1.2,'the same assignment in another key order keeps the backend price');
  assert.deepEqual(pricing.glitch,[[[1,25],[4,25],[5,24]],[[1,20],[3,45]],[[1,25],[2,0]],[[1,0],[2,25]]],'a run of zeros between readings goes; the refuel jump after it stays; an unconfirmed last or first zero is left to despike');
  assert.equal(pricing.unset.cost,null,'A missing backend price is never 0');assert.equal(pricing.missing.cost,null);assert.equal(pricing.missing.source,'pending');assert.equal(pricing.unassigned.source,'unassigned');

  const header=await page.evaluate(async()=>{
    const {updateCostHeader}=await import('/deepal_companion/frontend/companion-cost-design.js');
    const nodes={'[data-energy-total]':{textContent:''},'[data-cost-total]':{textContent:'',title:''}};
    const root={querySelector:selector=>selector==='.cost-kpis'?null:nodes[selector]};
    const panel={t:(k,...a)=>k.replace(/\{(\d+)\}/g,(_,i)=>a[i]),shadowRoot:{querySelector:()=>root},dashboardSummary:{energy:12.5,cost:3,total:2,priced:2,battery_estimated:1},sessionFormat:()=>({number:{format:value=>String(value)},money:{format:value=>'€'+value}})};
    updateCostHeader(panel);const estimated=nodes['[data-energy-total]'].textContent;
    panel.dashboardSummary={...panel.dashboardSummary,battery_estimated:0};updateCostHeader(panel);
    return {estimated,measured:nodes['[data-energy-total]'].textContent};
  });
  assert.equal(header.estimated,'≈ 12.5 kWh');assert.equal(header.measured,'12.5 kWh');
  /* Costs tab total: electricity + confirmed fuel; unpriced only -> "—"; a refuelling saved in another currency -> "—" and no fuel column.
     Chart: one column per week of the month (1–7, 8–14, 15–21, 22–28, 29–end) with the week's total above it */
  /* every case is a real backend answer (tests/test_ui_contracts.py): the rows and the totals belong together */
  const COSTS=require('./fixtures/cost_timeline_contract.json');
  const costTop=await page.evaluate(cases=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,F=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}});
    const money=v=>new Intl.NumberFormat('en',{style:'currency',currency:'EUR'}).format(v),fm={money},ctx={fmt:F,lang:'en',currency:'EUR'};
    const top=name=>{const c=cases[name];return EN.costTimelineTop(c.charges,{month:c.start,next:c.end,fuel:c.fuel,expenses:c.expenses,fm,money},ctx);};
    const read=html=>{const h=document.createElement('div');h.innerHTML=html;const weeks=[...h.querySelectorAll('[data-cct-week]')];return {total:h.querySelector('.cct-sum b').textContent,fuelBars:h.querySelectorAll('rect.f').length,elBars:h.querySelectorAll('rect.e').length,
      weeks:weeks.length,tips:weeks.map(n=>n.dataset.tip),heads:weeks.map(n=>n.querySelector('.tv')?.textContent||''),focusable:weeks.every(n=>n.getAttribute('tabindex')==='0'&&n.getAttribute('aria-label')),role:h.querySelector('.cct-chart svg')?.getAttribute('aria-label'),
      widths:[...h.querySelectorAll('rect.e')].map(r=>Number(r.getAttribute('width'))),heights:[...h.querySelectorAll('rect.e,rect.f')].map(r=>Number(r.getAttribute('height'))),split:!!h.querySelector('.cct-split'),fuelLegend:!!h.querySelector('.cct-lg .f'),km:h.querySelector('.cct-km')?.textContent||''};};
    return {
      perKm:read(top('per_km')),perKmMissing:read(top('per_km_unpriced')),perKmEst:read(top('per_km_estimated')),perKmFree:read(top('per_km_free')),perKmShort:read(top('per_km_short')),
      both:read(top('both')),unpriced:read(top('unpriced')),foreign:read(top('foreign')),ev:read(top('ev')),february:read(top('february')),
      noAnswer:read(EN.costTimelineTop(cases.both.charges,{month:cases.both.start,next:cases.both.end,fuel:cases.both.fuel,expenses:null,fm,money},ctx)),
    };
  },COSTS);
  assert.equal(costTop.perKm.km,'€0.11 / km · 500 km','cost per km = month total / month km');assert.equal(costTop.perKmMissing.km,'','unpriced items: no cost per km (it would be understated)');assert.equal(costTop.perKmEst.km,'≈ €0.02 / km · 100 km','an estimated total gives an estimated cost per km');assert.equal(costTop.perKmFree.km,'€0.00 / km · 100 km','a confirmed free month is shown, not hidden');assert.equal(costTop.both.km,'','no km known: no cost per km');assert.equal(costTop.perKmShort.km,'','under 1 km: no cost per km');assert.equal(costTop.unpriced.km,'','unknown total: no cost per km');
  assert.equal(costTop.both.total,'€53.50','month total adds electricity and confirmed fuel');
  assert.equal(costTop.noAnswer.total,'—','without the backend totals nothing is added up in the browser');assert.equal(costTop.noAnswer.km,'');assert.equal(costTop.noAnswer.weeks,5,'the chart of the known rows stays');
  assert.equal(costTop.unpriced.total,'—','only unpriced costs: no total, never 0');
  assert.equal(costTop.foreign.total,'—','a refuelling saved in another currency is not added to the HA currency total');
  assert.equal(costTop.foreign.fuelBars,0,'nor drawn in its columns');
  assert.equal(costTop.foreign.heads[0],'€2.50','the week total leaves the foreign refuelling out');
  assert.equal(costTop.both.weeks,5,'January: five week columns');assert.equal(costTop.february.weeks,4,'a 28-day February: four');
  assert.deepEqual(costTop.both.heads,['€53.50','Free','','','—'],'week totals above the columns: sum, a confirmed free week, an empty week, only unpriced -> —');
  assert.equal(costTop.unpriced.heads[0],'—','a week with only unpriced items says —, never €0');
  assert.ok(/^(Jan 1|1)/.test(costTop.both.tips[0]),'the tip starts with the date range: '+costTop.both.tips[0]);
  assert.ok(/Electricity €3\.50 · Fuel €50\.00/.test(costTop.both.tips[0]),'week tip sums electricity and fuel: '+costTop.both.tips[0]);
  assert.ok(costTop.both.tips[1].includes('Electricity Free'),'a confirmed free week says Free, not —: '+costTop.both.tips[1]);
  assert.ok(costTop.both.tips[2].includes('Electricity —'),'a week without charges stays —');
  assert.ok(costTop.both.tips[4].includes('1 unpriced'),'unpriced charges are counted in the tip: '+costTop.both.tips[4]);
  assert.ok(costTop.both.focusable,'every column is keyboard-focusable and labelled');assert.equal(costTop.both.role,'Cost per week');
  assert.ok(costTop.both.widths.every(w=>w>=30),'week columns are wide: '+costTop.both.widths);
  assert.ok(costTop.both.heights.every(h=>h>=3),'a small cost beside a full tank stays visible');
  assert.equal(costTop.ev.split||costTop.ev.fuelLegend||costTop.ev.fuelBars>0,false,'an electric car: no split bar, no Fuel legend, no fuel column');
  /* Home Assistant Date and Time Compliance on chart columns and tooltips: the same rows under three HA preference profiles. */
  const costAxis=await page.evaluate(cases=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,money=v=>new Intl.NumberFormat('en',{style:'currency',currency:'EUR'}).format(v);
    const run=locale=>{const F=window.__DEEPAL_COMPANION_UI.format({locale:{...locale,time_zone:'server'},config:{time_zone:'UTC'}}),h=document.createElement('div');
      h.innerHTML=EN.costTimelineTop(cases.both.charges,{month:cases.both.start,next:cases.both.end,fuel:cases.both.fuel,expenses:cases.both.expenses,fm:{money},money},{fmt:F,lang:locale.language,currency:'EUR'});
      const w=h.querySelector('[data-cct-week]');return {tip:w?.dataset.tip||'',label:w?.getAttribute('aria-label')||'',dm:F.dm(cases.both.start)};};
    return {us:run({language:'en-US',date_format:'MDY',time_format:'12'}),el:run({language:'el',date_format:'DMY',time_format:'24'}),de:run({language:'de',date_format:'YMD',time_format:'24'})};
  },COSTS);
  assert.ok(costAxis.us.tip.startsWith('Jan 1–Jan 7'),'US chart tip uses MDY day range: '+costAxis.us.tip);
  assert.ok(costAxis.el.tip.startsWith('1 Ιαν–7 Ιαν'),'Greek chart tip uses localised DMY day range: '+costAxis.el.tip);
  assert.ok(costAxis.de.tip.startsWith('2026 Jan 1–2026 Jan 7'),'German YMD chart tip keeps the year first: '+costAxis.de.tip);
  assert.ok(costAxis.us.label===costAxis.us.tip&&costAxis.el.label===costAxis.el.tip,'the chart column label and tooltip share one HA date format');
  assert.ok(costAxis.el.tip.includes('Ηλεκτρισμός')||costAxis.el.tip.includes('Electricity')||costAxis.el.tip.includes('€'),'the chart tip keeps its amounts: '+costAxis.el.tip);
  /* "This month" list: charges as .fh-row rows with the backend cost; Free only for a confirmed 0, Not priced when missing (never €0);
     an electric car lists the charges alone, newest first; the costs tab has no Charging profiles button */
  const costList=await page.evaluate(()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,F=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}}),month=Date.UTC(2026,0,1),next=Date.UTC(2026,1,1);
    const money=v=>new Intl.NumberFormat('en',{style:'currency',currency:'EUR'}).format(v);
    const ctx={fmt:F,lang:'en',currency:'EUR'},tl={month,next,prev:Date.UTC(2025,11,1),now:Date.UTC(2026,0,31),fuel:null,money,canEdit:true,name:g=>g.where};
    const charges=[{s:Date.UTC(2026,0,3,10),pricing:{cost:2.5,energy:12.4,estimated:false},where:'Home'},{s:Date.UTC(2026,0,20,8),pricing:{cost:0,free:true,energy:6.1},where:'Work'},{s:Date.UTC(2026,0,12,18),pricing:{cost:null,energy:7.2},where:'Public'},{s:Date.UTC(2026,0,25,9),live:true},{s:Date.UTC(2025,11,30,9),pricing:{cost:1}}];
    const rows=EN.costTimelineCharges(charges,tl,ctx),h=document.createElement('div');h.innerHTML=EN.renderCostTimeline(charges,tl,ctx);
    const list=[...h.querySelectorAll('.cct-list .fh-row')];
    return {count:rows.length,order:list.map(n=>n.dataset.charge),values:list.map(n=>n.querySelector('.fh-v').textContent),tags:list.map(n=>!!n.querySelector('.fh-v .cct-tag')),sub:list[2]?.querySelector('.fh-m small').textContent,
      head:h.querySelector('.cct-list .fh-hd').textContent,profiles:h.querySelectorAll('[data-cc="profiles"]').length,add:h.querySelectorAll('[data-fh="add"]').length,focus:list.every(n=>(n.getAttribute('tabindex')==='0'||n.querySelector('button.fh-ed[aria-label]'))&&n.getAttribute('aria-label')) /* an administrator's row holds its own edit button, so the row itself is no second stop */,
      expected:[Date.UTC(2026,0,20,8),Date.UTC(2026,0,12,18),Date.UTC(2026,0,3,10)].map(String)};
  });
  assert.equal(costList.count,3,'the live charge and other months stay out of the list');
  assert.deepEqual(costList.order,costList.expected,'newest first');
  assert.deepEqual(costList.values,['Free','Not priced','€2.50'],'backend cost, Free for a confirmed 0, Not priced when missing');
  assert.deepEqual(costList.tags,[true,true,false],'Free and Not priced are small tags');
  assert.ok(!costList.values.some(v=>/€0/.test(v)),'never €0 for a charge');
  assert.equal(costList.sub,'12.4 kWh · Home','kWh and the profile name');
  assert.equal(costList.head,'Transactions3 entries');
  assert.equal(costList.profiles,1,'the costs tab ends with the Charging profiles & tariffs action');assert.equal(costList.add,0,'an electric car: no Add refuelling');
  assert.ok(costList.focus,'rows are keyboard-focusable and labelled');
  /* Per day cards (Day · km · Consumption · Charged, bottom tier with SoC, trips, charge pill); nothing expands;
     PHEV fuel only in one bottom line (consumed apart from the recorded refuelling) with an amber dot in the row; no bars, no petrol column */
  /* day starts reuse one formatter per zone, with the same results as a fresh one */
  const zoned=await page.evaluate(()=>{
    const E=window.__DEEPAL_COMPANION_ENERGY,Real=Intl.DateTimeFormat,bad=[];
    const direct=(offset,tz,now)=>{const fields=(s,time)=>Object.fromEntries(new Real('en-CA',{timeZone:tz,...(time?{hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'}:{}),year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(s)).map(p=>[p.type,p.value]));const a=fields(now),target=Date.UTC(+a.year,+a.month-1,+a.day+offset);let g=target;for(let i=0;i<3;i++){const l=fields(g,true);g+=target-Date.UTC(+l.year,+l.month-1,+l.day,+l.hour,+l.minute,+l.second);}return g;};
    for(const tz of ['Europe/Athens','America/New_York','Asia/Kathmandu','Pacific/Honolulu','UTC'])for(const base of [Date.UTC(2026,2,29,0,30),Date.UTC(2026,9,25,0,30),Date.UTC(2026,2,8,6,30),Date.UTC(2026,11,31,22,30)])for(const offset of [-6,0,1])if(E.periodDayStart(offset,tz,base)!==direct(offset,tz,base))bad.push([tz,base,offset]);
    let built=0;Intl.DateTimeFormat=function(...a){built++;return new Real(...a);};
    try{for(let i=0;i<300;i++)E.periodDayStart(0,'Australia/Perth',Date.UTC(2026,0,1)+i*36e5);}finally{Intl.DateTimeFormat=Real;}
    return {bad,built};
  });
  assert.deepEqual(zoned.bad,[],'day starts match the direct calculation');assert.ok(zoned.built<=2,'one formatter per zone and kind, not one per call: '+zoned.built);
  const perDay=await page.evaluate(()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,fmt=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}}),now=Date.UTC(2026,0,10,12);
    const day=i=>fmt.dayStart(now,-i),days=[0,1,2,3].map(i=>({t:day(i),key:day(i),km:[2.3,16,41,0.5][i],n:i===2?1:0,kwh:i===2?3.9:0,batteryUsed:[2,4.8,5.5,0.2][i],fuel:[0,0,2.1,0.3][i]})).reverse();
    const m={days,timezone:'UTC',now,fuelUsed:true};
    const f=(n,d)=>new Intl.NumberFormat('en',{maximumFractionDigits:d,minimumFractionDigits:d}).format(n),lbl=t=>fmt.dayStart(t)===fmt.dayStart(now)?'Today':fmt.dm(t);
    const refuels={rows:[{t:day(2)+9*36e5,litres:32,total:58.4,currency:'EUR'}],dayTotals:{'2026-01-08':{total:58.4,currency:'EUR'}},currency:'EUR',fm:{litres:v=>f(v,1)+' L'},money:v=>new Intl.NumberFormat('en',{style:'currency',currency:'EUR'}).format(v)};
    const host=document.createElement('div');host.className='enpanel';host.style.width='390px';
    const render=(ctx)=>{host.innerHTML='<style>'+EN.styles+'</style><div class="en-body">'+EN.perDayTable(m,{lang:'en',fmt,now,...ctx},f,lbl)+'</div>';document.body.append(host);};
    const fuelLine=k=>{const l=[...host.querySelectorAll('.en-dx[data-dx="'+k+'"] .en-dxf')].map(x=>x.textContent);return l.length?l.join(' | '):null;};
    const rateOf=(fuel,km,unallocated=0)=>{const d=day(2);host.innerHTML=EN.perDayTable({...m,fuelModel:{unallocatedInPeriod:unallocated},days:[{t:d,key:d,km,n:0,kwh:0,batteryUsed:1.5,fuel}]},{lang:'en',fmt,now,hasFuel:true},f,lbl);return [host.querySelector('.en-dxf').textContent,host.querySelector('.en-cn b').textContent,host.querySelector('.en-fuel-avg')?.textContent??null];};
    const rates={short:rateOf(2.5,4.9),five:rateOf(2.5,5),fifty:rateOf(2.5,50),over:rateOf(2,80),unallocated:rateOf(2,80,2)};
    render({hasFuel:true,refuels});
    const rows=[...host.querySelectorAll('.en-tb[data-day]')],hd=host.querySelector('.en-tb.h');
    const out={rates,order:rows.map(r=>Number(r.dataset.day)),today:rows[0].classList.contains('td'),heads:[...hd.querySelectorAll('[data-ensort]')].map(b=>b.dataset.ensort),labels:[...hd.querySelectorAll('[data-ensort]')].map(b=>b.getAttribute('aria-label')),unitHead:hd.textContent,sticky:getComputedStyle(hd).position,minH:Math.min(...rows.map(r=>r.getBoundingClientRect().height)),
      cells:rows.map(r=>r.children.length-(r.querySelector('.en-dx')?1:0)),cons:rows.map(r=>r.children[2].querySelector('.en-cn b')?.firstChild.textContent.trim()||r.children[2].textContent),dots:rows.map(r=>!!r.querySelector('.en-fdot')),noChevron:host.querySelectorAll('.en-dxt,.en-chv,[aria-expanded]').length===0,bar:host.querySelectorAll('.en-bar').length,
      dotRole:[...host.querySelectorAll('.en-fdot')].every(i=>i.getAttribute('role')==='img'&&i.getAttribute('aria-label')),weekday:rows[2].querySelector('.d em')?.textContent,overflow:host.querySelector('.en-pd').scrollWidth-host.querySelector('.en-pd').clientWidth};
    /* bottom tier from real series: battery start -> end, trips with driving minutes, charge duration; the cost text is added by decorate */
    out.d2=fuelLine(day(2));const d2=day(2),m2={...m,batt:[[d2,64],[d2+864e5-1,73]],drv:[{s:d2+1e6,e:d2+1e6+30*6e4,km:5},{s:d2+1e7,e:d2+1e7+12*6e4,km:3}],chg:[{s:d2+2e6,e:d2+2e6+72*6e4}]};
    host.innerHTML='<style>'+EN.styles+'</style><div class="en-body">'+EN.perDayTable(m2,{lang:'en',fmt,now,hasFuel:false},f,lbl)+'</div>';document.body.append(host);
    const badgeOf=(chg)=>{host.innerHTML='<style>'+EN.styles+'</style><div class="en-body">'+EN.perDayTable({...m2,chg},{lang:'en',fmt,now,hasFuel:false},f,lbl)+'</div>';return host.querySelector('.en-dx[data-dx="'+d2+'"] .en-dxc')?.textContent.replace(/\s+/g,' ').trim()??null;};
    out.badge={ac:badgeOf([{s:d2+2e6,e:d2+2e6+72*6e4}]),dc:badgeOf([{s:d2+2e6,e:d2+2e6+72*6e4,dc:true}]),mixed:badgeOf([{s:d2+2e6,e:d2+2e6+72*6e4},{s:d2+3e6,e:d2+3e6+6e4,dc:true}]),noCharge:badgeOf([])};
    host.innerHTML='<style>'+EN.styles+'</style><div class="en-body">'+EN.perDayTable(m2,{lang:'en',fmt,now,hasFuel:false},f,lbl)+'</div>';
    out.chargeLine=badgeOf([{s:d2+2e6,e:d2+2e6+72*6e4,dc:true,from:33,to:100}]);
    host.innerHTML='<style>'+EN.styles+'</style><div class="en-body">'+EN.perDayTable(m2,{lang:'en',fmt,now,hasFuel:false},f,lbl)+'</div>';
    const tier=host.querySelector('.en-dx[data-dx="'+d2+'"]');out.tier={soc:tier.querySelector('.soc')?.textContent,txt:tier.querySelector('.en-dxm').textContent,pill:tier.querySelector('.en-dx-cost b').textContent,pillShown:!tier.querySelector('.en-dx-cost').hidden,total:host.querySelector('.en-tb[data-day="'+d2+'"] .en-cn > small')?.textContent};
    /* free, paid and unpriced charging: ChargingCosts.decorate fills the day's cost line from backend results */
    const costs=Object.create(EN.ChargingCosts.prototype);Object.assign(costs,{host,card:{_hass:{user:{is_admin:true}}},result:g=>g.res,money:v=>'€'+v.toFixed(2),record:()=>null,label:()=>'',number:v=>String(v),profileRemoved:()=>false});
    const decorate=(list,totals)=>{costs.dayTotals=totals===undefined?{}:totals;render({hasFuel:true,refuels});costs.decorate({...m,chg:list},{});const b=host.querySelector('.en-dx[data-dx="'+day(2)+'"] .en-dx-cost');return b.hidden?null:b.querySelector('b').textContent;};
    const at=day(2)+3600e3;
    const D='2026-01-08';out.paid=decorate([{s:at,e:at+1,res:{cost:1.72,costEstimated:true}}],{[D]:{cost:1.72,sessions:1,priced:1,free:false,estimated:true}});out.free=decorate([{s:at,e:at+1,res:{cost:0}}],{[D]:{cost:0,sessions:1,priced:1,free:true,estimated:false}});out.unpriced=decorate([{s:at,e:at+1,res:{cost:null}}],{[D]:{cost:null,sessions:1,priced:0,free:false,estimated:false}});out.mixed=decorate([{s:at,e:at+1,res:{cost:0}},{s:at+9,e:at+10,res:{cost:null}}],{[D]:{cost:0,sessions:2,priced:1,free:true,estimated:false}});
    /* the charger side is the backend's day total: "≈" only when it is worked out, hidden when a charge of the day has none */
    const sideOf=(energy,estimated,sessions=1)=>{decorate([{s:at,e:at+1,res:{cost:7.35}}],{[D]:{cost:7.35,sessions,priced:1,free:false,estimated,energy,energy_estimated:estimated}});const n=host.querySelector('.en-dx[data-dx="'+day(2)+'"] .en-dx-side');return n.hidden?null:n.textContent;};
    out.side={receipt:sideOf(14.691,false),estimate:sideOf(14.676,true),unknown:sideOf(null,false),older:sideOf(undefined,false),fewer:sideOf(14.691,false,0)};
    out.notArchived=decorate([{s:at,e:at+1,res:{cost:null}}]);out.oldBackend=decorate([{s:at,e:at+1,res:{cost:2.5}}],null);out.browserSum=decorate([{s:at,e:at+1,res:{cost:1}},{s:at+9,e:at+10,res:{cost:2}}],{[D]:{cost:3.5,sessions:2,priced:2,free:false,estimated:false}});
    out.stale=decorate([{s:at,e:at+1,pricing:{cost:1},res:{cost:null,source:'pending'}}],{[D]:{cost:1,sessions:1,priced:1,free:false,estimated:false}});
    costs.historyError=true;decorate([{s:at,e:at+1,res:{cost:null}}],null);out.errorNote=host.querySelector('.en-load-error')?.textContent;costs.historyError=false;
    out.noCharge=[...host.querySelectorAll('.en-dx')].filter(n=>n.dataset.dx!==String(day(2))).every(n=>!n.querySelector('.en-dx-cost'));
    out.legacyRefuel=(()=>{render({hasFuel:true,refuels:{...refuels,dayTotals:null}});return (fuelLine(day(2))||'').includes('Refuelling cost');})();
    m.fuelUsed=false;render({hasFuel:true,refuels:{...refuels,average:{l_per_100km:5.46}}}); /* an older field: ignored */
    out.flat={d2:fuelLine(day(2)),d3:fuelLine(day(3)),dots:[...host.querySelectorAll('.en-tb[data-day]')].map(r=>!!r.querySelector('.en-fdot')),avg:host.querySelector('.en-fuel-avg')?.textContent};
    m.fuelUsed=true;
    render({hasFuel:false});out.ev={heads:host.querySelectorAll('.en-tb.h [data-ensort]').length,dots:host.querySelectorAll('.en-fdot').length,fuel:/Fuel|Petrol|L\/100/.test(host.textContent)};
    host.style.width='320px';out.narrow=host.querySelector('.en-pd').scrollWidth-host.querySelector('.en-pd').clientWidth;host.remove();return out;
  });
  assert.equal(perDay.badge.ac,'AC1h 12′Added to battery3.9 kWhFrom charger','an AC charge has its own line; without levels those are left out');
  assert.equal(perDay.badge.dc,'DC1h 12′Added to battery3.9 kWhFrom charger');
  assert.equal(perDay.chargeLine,'DC33% → 100%1h 12′Added to battery3.9 kWhFrom charger','the charge shows its own levels, not those of the day');
  assert.deepEqual(perDay.side,{receipt:'From charger14.7 kWh',estimate:'From charger≈ 14.7 kWh',unknown:null,older:null,fewer:null},'the charger side is shown only when it is known for the whole day');
  assert.equal(perDay.badge.mixed,'ACDC2 charges1h 13′Added to battery3.9 kWhFrom charger','several charges: a line each, then the totals of the day');
  assert.equal(perDay.badge.noCharge,'ChargingAdded to battery3.9 kWhFrom charger','without its charges the box names no kind and no levels');
  assert.equal(perDay.today,true,'today first and marked');assert.ok(perDay.order[0]>perDay.order[1],'newest first');
  assert.deepEqual(perDay.heads,['day','km','bat','chg'],'four sortable columns, no petrol column');assert.ok(perDay.labels.every(l=>/^Sort by /.test(l)),'translated sort labels');
  assert.ok(perDay.unitHead.includes('Consumption')&&perDay.unitHead.includes('Charged'),'compact text headings: '+perDay.unitHead);
  assert.equal(perDay.sticky,'sticky');assert.ok(perDay.minH>=44,'rows are 44 px touch height: '+perDay.minH);
  assert.deepEqual(perDay.cells,[4,4,4,4],'Day, km, consumption, charged (no chevron)');assert.equal(perDay.cons[2],'13.4','kWh/100 km = 5.5 kWh over 41 km');assert.equal(perDay.cons[3],'0.2','a day under 5 km shows its total kWh');assert.equal(perDay.cons[0],'2.0','2.3 km: total kWh, no rate');
assert.deepEqual(perDay.rates,{short:['Fuel consumed 2.5 L','1.5 kWh',null],five:['Fuel consumed 2.5 L','30.0 kWh/100 km',null],fifty:['Fuel consumed 2.5 L','3.0 kWh/100 km',null],over:['Fuel consumed 2.0 L','1.9 kWh/100 km','≈ 2.5 L/100 km (average)'],unallocated:['Fuel consumed 2.0 L','1.9 kWh/100 km','≈ 5.0 L/100 km (average)']},'kWh/100 km from 5 km; litres only per day; one petrol average over 50 km, unallocated petrol included');
  assert.deepEqual(perDay.dots,[false,false,true,true],'amber fuel dot only on days with fuel activity');assert.equal(perDay.bar,0,'no consumption bars');
  assert.ok(perDay.noChevron,'cards do not expand: no chevron or aria-expanded');assert.ok(perDay.dotRole,'the fuel dot is an image with a label');
  assert.equal(perDay.weekday,new Intl.DateTimeFormat('en',{weekday:'short',timeZone:'UTC'}).format(new Date(Date.UTC(2026,0,8))));
  assert.ok(perDay.overflow<=0&&perDay.narrow<=0,'no horizontal overflow at 390 and 320 px: '+perDay.overflow+'/'+perDay.narrow);
  assert.equal(perDay.d2,'Fuel consumed 2.1 L | Fuel added 32.0 L · Refuelling cost €58.40','consumed and added are two lines');
  assert.deepEqual(perDay.tier,{soc:'Battery of the day 64% → 73%',txt:'Battery of the day 64% → 73%2 trips · 42 min driving',pill:'1h 12′',pillShown:true,total:'5.5 kWh total'},'bottom tier: '+JSON.stringify(perDay.tier));
  assert.equal(perDay.paid,'≈ €1.72','paid, estimated');assert.equal(perDay.free,'Free charging','free is not missing price');assert.equal(perDay.unpriced,'Price not set');assert.equal(perDay.mixed,'Free charging *','some sessions unpriced');assert.ok(perDay.noCharge,'no cost line on days without charging');
  assert.equal(perDay.notArchived,'Price not set','a day the backend has no total for is not priced');assert.equal(perDay.oldBackend,null,'an older backend without day totals: no day cost, never added up in the browser');
  assert.equal(perDay.browserSum,'€3.50','the day cost is the backend total, not a browser sum of the sessions');assert.equal(perDay.stale,null,'a charge edited but not read back hides its day cost');
  assert.equal(perDay.errorNote,'Charging costs could not be loaded.','a failed session read shows a note');assert.equal(perDay.legacyRefuel,false,'no refuelling day total from the backend: no refuelling cost line');
  assert.equal(perDay.flat.d2,'Fuel added 32.0 L · Refuelling cost €58.40','no fuel consumption without a real volume drop; the refuelling stays');
  assert.equal(perDay.flat.d3,null,'no empty fuel line');
  assert.deepEqual(perDay.flat.dots,[false,false,true,false]);assert.equal(perDay.flat.avg,undefined,'no petrol used in the period: no average');
  assert.deepEqual(perDay.ev,{heads:4,dots:0,fuel:false},'electric car: nothing petrol-related');
  /* the session read end to end: a rejected sessions request shows one note and is not retried; a later success clears it
     and uses the backend's {rows, day_totals}; an answer that arrives after a newer read is dropped */
  const flow=await page.evaluate(async()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,fmt=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}}),now=Date.UTC(2026,0,10,12),t=fmt.dayStart(now,-1),at=t+3600e3,D='2026-01-09';
    const calls=[],answers=[];let mode='fail';
    const card={_c:{prefix:'s05'},_hass:{user:{is_admin:true},locale:{language:'en'},config:{currency:'EUR',time_zone:'UTC'},states:{},
      callWS:async m=>m.type==='frontend/get_user_data'?{value:{profiles:[],sessions:{}}}:{},
      companionRequest:(op,data)=>{calls.push([op,data]);if(op!=='sessions')return Promise.resolve({});
        if(mode==='fail')return Promise.reject(new Error('down'));
        if(mode==='hold')return new Promise(res=>answers.push(res));
        const rows=[{s:at,e:at+1,pricing:{cost:mode==='late'?9:1.5,source:'battery',estimated:false}}];
        return Promise.resolve(data.day_totals?{rows,day_totals:{[D]:{cost:1.5,sessions:1,priced:1,free:false,estimated:false}}}:rows);}}};
    const host=document.createElement('div');host.className='enpanel';document.body.append(host);
    const m={days:[{t,key:t,km:5,n:1,kwh:4,batteryUsed:1,fuel:0}],chg:[{s:at,e:at+1}],t0:t,now,timezone:'UTC',fuelUsed:false};
    const f=(n,d)=>new Intl.NumberFormat('en',{maximumFractionDigits:d,minimumFractionDigits:d}).format(n);
    const paint=()=>{host.innerHTML='<style>'+EN.styles+'</style><div class="en-body">'+EN.perDayTable(m,{lang:'en',fmt,now,hasFuel:false},f,x=>fmt.dm(x))+'</div>';costs.decorate(m,{});};
    const cost=()=>{const b=host.querySelector('.en-dx-cost b.cc-day-cost');return b&&!b.closest('.en-dx-cost').hidden?b.textContent.split(' · ')[0]:null;},note=()=>host.querySelector('.en-load-error')?.textContent||null;
    const costs=new EN.ChargingCosts(card,host);await costs.ready;const out={};
    out.failOk=await costs.history(m);paint();out.failNote=note();out.failCost=cost();
    await new Promise(r=>setTimeout(r,30));out.failCalls=calls.filter(c=>c[0]==='sessions').length;
    mode='ok';await costs.history(m);paint();out.okNote=note();out.okCost=cost();out.asked=calls.at(-1)[1].day_totals;
    mode='hold';const late=costs.history(m);mode='ok';const newer=await costs.history(m);
    mode='late';answers[0]([{s:at,e:at+1,pricing:{cost:9}}]);out.lateResult=await late;out.newer=newer;paint();out.afterLate=cost();out.pricing=m.chg[0].pricing.cost;
    /* a save while a period loads: nothing is decorated or sent, the load is marked and redone once it ends; an open edit waits */
    costs.loading=7;costs.rerun=()=>{out.reran=(out.reran||0)+1;};const sent=calls.length;out.whileLoading=await costs.refreshShown();out.sentWhileLoading=calls.length-sent;out.missed=costs.missedRun;
    costs.loading=0;out.resumed=costs.resume();out.resumedTwice=costs.resume();costs.dirty=true;costs.missedRun=true;out.dirtyResume=costs.resume();costs.dirty=false;costs.missedRun=false;
    /* an edit typed while the save read runs is never redrawn; one redraw follows the save or Cancel */
    out.reran=0;let drawn=0;const decorate=costs.decorate;costs.decorate=(...a)=>{drawn++;return decorate.apply(costs,a);};
    mode='hold';const pending=costs.refreshShown();costs.dirty=true;answers.at(-1)({rows:[],day_totals:{}});out.dirtyResult=await pending;out.drawnWhileDirty=drawn;out.flagged=costs.missedRun;
    costs.dirty=false;out.afterSave=costs.resume();out.rerunCount=out.reran;out.drawnAfter=drawn;costs.decorate=decorate;mode='ok';
    /* a closed sheet (autosave after closing): no sessions read, nothing drawn */
    host.remove();const before=calls.length;out.detached=await costs.refreshShown();out.detachedCalls=calls.length-before;
    return out;
  });
  assert.deepEqual([flow.whileLoading,flow.sentWhileLoading,flow.missed,flow.resumed,flow.resumedTwice,flow.reran,flow.dirtyResume],[false,0,true,true,false,1,false],'a save during a period load never decorates the old body; the load is redone once, not during an edit');
  assert.deepEqual([flow.dirtyResult,flow.drawnWhileDirty,flow.flagged],[false,0,true],'a busy editor is not redrawn after the read');
  assert.deepEqual([flow.afterSave,flow.rerunCount,flow.drawnAfter],[true,1,0],'exactly one redraw (the period load) after save or Cancel');
  assert.deepEqual([flow.detached,flow.detachedCalls],[false,0],'a detached sheet sends no sessions request');
  assert.equal(flow.failOk,true);assert.equal(flow.failNote,'Charging costs could not be loaded.','a failed session read shows the note');assert.equal(flow.failCost,null,'and no day cost');
  assert.equal(flow.failCalls,1,'a failed read is not retried by itself');
  assert.equal(flow.okNote,null,'a later successful read clears the note');assert.equal(flow.okCost,'€1.50','the {rows, day_totals} reply gives the day cost');assert.equal(flow.asked,true,'the card asks for day totals');
  assert.equal(flow.lateResult,false,'an answer that arrives after a newer read is dropped');assert.equal(flow.newer,true);assert.equal(flow.afterLate,'€1.50','the late answer does not replace the newer totals');assert.equal(flow.pricing,1.5,'nor the newer pricing');
  /* ───── final-release-quality: odometer split, session matching, autosave, cost states, charger/battery side ───── */
  const split=await page.evaluate(()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,U=Date.UTC,m5=min=>min*60000;
    const run=(odo,pow,tz,t0,days)=>{const m=EN.model({batt:[],ac:[],dc:[],fuel:[],odo:odo.map(([t,v])=>[t,String(v)]),pow},pow.at(-1)[0]+3600000,18.4,t0,days,true,tz);return m.days.map(d=>d.km);};
    const a=U(2026,0,1,23,50),b=U(2026,0,2,0,0),c=U(2026,0,2,0,20);
    const utc=run([[a,1000],[b,1004],[c,1012]],[[a,'on'],[c,'off']],'UTC',U(2026,0,1),2);
    /* a drive fully inside one day keeps its whole distance on that day */
    const i1=U(2026,0,1,10,0),i2=U(2026,0,1,10,30),inside=run([[i1,500],[i2,503]],[[i1,'on'],[i2,'off']],'UTC',U(2026,0,1),2);
    /* DST: Athens clocks go forward on 2026-03-29 (a 23 h day); two drives, one over each midnight */
    const d1=U(2026,2,28,21,50),d2=U(2026,2,28,22,0),d3=U(2026,2,28,22,20),e1=U(2026,2,29,20,50),e2=U(2026,2,29,21,0),e3=U(2026,2,29,21,10);
    const dst=run([[d1,1000],[d2,1004],[d3,1012],[e1,1012],[e2,1017],[e3,1020]],[[d1,'on'],[d3,'off'],[e1,'on'],[e3,'off']],'Europe/Athens',U(2026,2,27,22,0),3);
    /* no odometer sample strictly inside the drive: the distance is shared by elapsed time (an estimate) and conserved */
    const fb=run([[a,1000],[c,1012]],[[a,'on'],[c,'off']],'UTC',U(2026,0,1),2);
    const g1=U(2026,0,1,23,30),g2=U(2026,0,2,1,0),sixty=run([[g1,2000],[g2,2060]],[[g1,'on'],[g2,'off']],'UTC',U(2026,0,1),2);
    const m1=U(2026,0,1,12,0),m2=U(2026,0,3,12,0),multi=run([[m1,0],[m2,96]],[[m1,'on'],[m2,'off']],'UTC',U(2026,0,1),3);
    return {utc,inside,dst,fb,sixty,multi};
  });
  assert.deepEqual(split.utc,[4,8],'a drive over midnight is split by the odometer samples (23:50=1000, 00:00=1004, 00:20=1012)');
  assert.deepEqual(split.inside,[3,0],'a drive inside a day keeps its distance');
  assert.deepEqual(split.dst,[4,13,3],'DST day: parts follow the Home Assistant day boundaries and add up to 20 km');
  assert.deepEqual(split.fb,[4,8],'no sample inside the drive: shared by elapsed time, 12 km conserved');
  assert.deepEqual(split.sixty,[20,40],'60 km from 23:30 to 01:00 without samples: 20 + 40');
  assert.deepEqual(split.multi,[24,48,24],'a two-day drive without samples is shared by elapsed time: 96 km conserved');
  const match=await page.evaluate(()=>{
    const M=window.__DEEPAL_COMPANION_ENERGY.matchBackendRow,p=n=>({cost:n});
    return {
      byId:M({id:'a',s:1000},[{id:'a',s:5000,pricing:p(1)},{id:'b',s:1000,pricing:p(2)}])?.pricing.cost,
      twin:M({s:1000},[{id:'x',s:1000},{id:'y',s:1000}]),
      single:M({s:1000},[{id:'x',s:1000,pricing:p(3)},{id:'y',s:2000}])?.pricing.cost,
      recorder:M({s:1000},[{id:'recorder_1',s:1000,origin:'recorder',pricing:p(4)}]),recorderUnpriced:M({s:1000},[{id:'x',s:1000,origin:'recorder'}]),archived:M({s:1000},[{id:'x',s:1000,origin:'recorder',pricing:p(7)}])?.pricing.cost,
      recorderId:M({id:'recorder_1',s:1000},[{id:'recorder_1',s:1000,pricing:p(5)}]),
      off:M({s:1000},[{id:'x',s:2000,pricing:p(6)}])};
  });
  assert.equal(match.byId,1,'a stable id matches even when the start differs');
  assert.equal(match.twin,null,'two candidates with the same start stay unmatched');assert.equal(match.single,3,'exactly one same-start row matches');
  assert.equal(match.recorder,null,'recorder-only rows are never matched');assert.equal(match.recorderUnpriced,null);assert.equal(match.archived,7,'an archived charge from the Recorder matches like any other');assert.equal(match.recorderId,null);assert.equal(match.off,null,'no tolerance: another start is unmatched');
  const autosave=await page.evaluate(async()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,out={};
    const make=()=>{const sets=[],held=[];let mode='hold';
      const card={_c:{prefix:'t'+Math.random()},_hass:{user:{is_admin:true,id:'u'},locale:{language:'en'},config:{currency:'EUR',time_zone:'UTC'},states:{},
        callWS:async m=>{if(m.type==='frontend/get_user_data')return {value:{profiles:[{id:'home',name:'Home',price:0.2,free:false,source:'battery',entity:'',efficiency:90}],sessions:{}}};
          sets.push(JSON.parse(JSON.stringify(m.value)));if(mode==='conflict')throw new Error('Charging profiles changed elsewhere. Reload before saving.');if(mode==='ok')return {};return new Promise(res=>held.push(res));}}};
      const host=document.createElement('div');host.className='enpanel';document.body.append(host);return {card,host,sets,held,setMode:v=>{mode=v;}};};
    const open=async x=>{const costs=new EN.ChargingCosts(x.card,x.host);await costs.ready;costs.editor='profiles';costs.editorNode=document.createElement('div');x.host.append(costs.editorNode);costs.renderEditor();return costs;};
    const type=(costs,value)=>{const input=costs.editorNode.querySelector('[name=price]');input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));};
    const tick=()=>new Promise(r=>setTimeout(r,0));
    /* close during a save: the save in flight finishes, then what was typed meanwhile is sent, then the editor closes */
    {const x=make(),costs=await open(x);type(costs,'0.31');const first=costs.autoSaveProfiles();await tick();type(costs,'0.42');
      costs.editorNode.querySelector('[data-cc=close]').click();await tick();out.closedEarly=costs.editor===null;x.held[0]({});await first;
      for(let i=0;i<20&&x.held.length<2;i++)await tick();x.held[1]?.({});for(let i=0;i<20&&costs.editor!==null;i++)await tick();
      out.sets=x.sets.map(v=>v.profiles[0].price);out.closed=costs.editor===null;out.saving=costs.saving;costs.dispose();}
    /* an invalid price on close keeps the editor open with a message and sends nothing; closing again discards */
    {const x=make(),costs=await open(x);type(costs,'-5');costs.editorNode.querySelector('[data-cc=close]').click();for(let i=0;i<20;i++)await tick();
      out.invalidOpen=costs.editor==='profiles';out.invalidSent=x.sets.length;out.invalidMsg=costs.editorNode.querySelector('[role=status]').textContent;
      costs.editorNode.querySelector('[data-cc=close]').click();for(let i=0;i<20&&costs.editor!==null;i++)await tick();out.invalidDiscard=costs.editor===null;costs.dispose();}
    /* the efficiency the receipts show (worked out by the backend) is offered, and saved only after a tap */
    {const x=make();x.setMode('ok');const asked=[];x.card._hass.companionRequest=async(op,data)=>{asked.push([op,data]);return {efficiency:{home:{percent:84,receipts:4,own:false}}};};
      const costs=await open(x);await tick();const box=costs.editorNode.querySelector('.cc-eff');out.eff={asked,shown:!box.hidden,text:box.textContent,before:x.sets.length};
      box.querySelector('[data-cc=use-efficiency]').click();out.eff.hiddenAfter=box.hidden;await costs.autoSaveProfiles();out.eff.saved=x.sets.map(v=>v.profiles[0].efficiency);costs.renderEditor();out.eff.stays=costs.editorNode.querySelector('.cc-eff').hidden;out.eff.reads=asked.length;costs.dispose();}
    /* a conflict says so, never "saved on this device only" */
    {const x=make();x.setMode('conflict');const costs=await open(x);type(costs,'0.5');await costs.autoSaveProfiles();out.conflict=costs.message;out.conflictLocal=JSON.parse(localStorage.getItem(costs.cacheKey)||'null')?.profiles?.[0]?.price??null;costs.dispose();}
    /* repeated cleanup is safe, and a save that ends after cleanup writes nothing into the closed sheet */
    {const x=make(),costs=await open(x);type(costs,'0.7');const run=costs.autoSaveProfiles();await tick();const status=costs.editorNode.querySelector('[role=status]');const before=status.textContent;
      costs.dispose();costs.dispose();x.held[0]({});await run;out.cleanup=status.textContent===before&&costs.disposed===true;}
    /* dispose during a save: the edit typed meanwhile is still sent once, after the save in flight */
    {const x=make(),costs=await open(x);type(costs,'0.31');const first=costs.autoSaveProfiles();await tick();type(costs,'0.42');
      costs.dispose();x.held[0]({});await first;for(let i=0;i<20&&x.held.length<2;i++)await tick();x.held[1]?.({});for(let i=0;i<20;i++)await tick();
      out.disposeSets=x.sets.map(v=>v.profiles[0].price);}
    return out;
  });
  assert.deepEqual(autosave.eff,{asked:[['costs_get',{efficiency:true}]],shown:true,text:'Your receipts show 84%4 charges from all paid profiles with receipt energyUse 84%',before:0,hiddenAfter:true,saved:[84],stays:true,reads:1},'efficiency suggestion: '+JSON.stringify(autosave.eff));
  assert.deepEqual(autosave.sets,[0.31,0.42],'newer edits made during a save are sent after it');assert.equal(autosave.closedEarly,false,'the editor stays until the saves are done');
  assert.equal(autosave.closed,true);assert.equal(autosave.saving,false);
  assert.equal(autosave.invalidOpen,true);assert.equal(autosave.invalidSent,0);assert(autosave.invalidMsg.includes('Not saved'),'invalid entry on close: '+autosave.invalidMsg);assert.equal(autosave.invalidDiscard,true,'a second close discards');
  assert(autosave.conflict.includes('Changed elsewhere')&&!autosave.conflict.includes('this device'),'conflict message: '+autosave.conflict);assert.equal(autosave.conflictLocal,0.2,'the local copy returns to the last saved one');
  assert.equal(autosave.cleanup,true,'repeated cleanup is safe and writes nothing after it');
  assert.deepEqual(autosave.disposeSets,[0.31,0.42],'an edit typed during a save is sent once after dispose');
  const sides=await page.evaluate(async cases=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,out={},T0=Date.UTC(2026,0,1),MONTH=T0,NEXT=Date.UTC(2026,1,1);
    const money=v=>'€'+v.toFixed(2),ctx={lang:'en',currency:'EUR'},day=n=>T0+n*864e5+36e5;
    const tl=fuel=>({month:MONTH,next:NEXT,prev:T0-864e5,now:NEXT+1,fuel,expenses:cases.per_km_estimated.expenses,fm:null,money});
    const priced=[{s:day(1),e:day(1)+36e5,pricing:{cost:2,free:false,energy:10,estimated:false}}];
    out.evKm=/cct-km/.test(EN.costTimelineTop(priced,tl(null),ctx));
    out.phevErr=EN.costTimelineTop(priced,tl({error:true}),ctx);
    const fuelCard={_hasFuel:()=>true,_hass:{companionRequest:()=>Promise.reject(new Error('down'))},_c:{}},evCard={_hasFuel:()=>false,_hass:{companionRequest:()=>Promise.reject(new Error('down'))},_c:{}};
    out.load=await window.__DEEPAL_COMPANION_FUEL.loadMonth(fuelCard,MONTH,NEXT);out.loadEv=await window.__DEEPAL_COMPANION_FUEL.loadMonth(evCard,MONTH,NEXT);
    /* Free only for pricing.free; a price of 0 on a paid tariff is money; a recorder-only charge waits to be archived */
    const rows=EN.costTimelineCharges([{s:day(2),e:day(2)+1,pricing:{cost:0,free:true,energy:5}},{s:day(3),e:day(3)+1,pricing:{cost:0,free:false,energy:5}},{s:day(4),e:day(4)+1,origin:'recorder',id:'recorder_1',kwh:6}],tl(null),ctx).sort((a,b)=>a.t-b.t).map(r=>r.html);
    out.free=/Free/.test(rows[0]);out.zero=!/Free/.test(rows[1])&&rows[1].includes('€0.00');out.waiting=rows[2].includes('Waiting to be archived')&&!rows[2].includes('Not priced');out.batteryOnly=rows[2].includes('added to battery (estimated)');
    const top=EN.costTimelineTop([...priced,{s:day(4),e:day(4)+1,origin:'recorder',id:'recorder_1',kwh:6}],tl(null),ctx);out.waitingKm=/cct-km/.test(top);out.waitingPending=top.includes('1 unpriced');
    /* the profile list: kWh come from the backend's priced energy, never undercounted silently */
    const card={_c:{prefix:'u'},_hass:{user:{is_admin:true},locale:{language:'en'},config:{currency:'EUR',time_zone:'UTC'},states:{},callWS:async m=>m.type==='frontend/get_user_data'?{value:{profiles:[{id:'p',name:'P',price:0.2,free:false,source:'battery',entity:'',efficiency:90}],sessions:{[String(Math.round(day(1)/1000))]:{start:day(1),profile:{id:'p'},energy:null,total:null},[String(Math.round(day(9)/1000))]:{start:day(9),profile:{id:'p'},energy:null,total:null}}}}:{}}};
    const host=document.createElement('div');document.body.append(host);const costs=new EN.ChargingCosts(card,host);await costs.ready;costs.model={chg:[{s:day(1),pricing:{energy:12.5}}]};costs.editor='profiles';costs.editorNode=document.createElement('div');host.append(costs.editorNode);costs.renderEditor();
    out.usage=costs.editorNode.querySelector('.cc-loc-t em').textContent;costs.dispose();
    /* Per day: the charging time is the backend's active_ms (a held live session does not grow); without it the label says session duration */
    const now=T0+10*36e5,t=EN.periodDayStart(0,'UTC',now),f=(n,d)=>String(n.toFixed(d)),fmt=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}});
    const pd=chg=>{const h=document.createElement('div');h.innerHTML=EN.perDayTable({days:[{t,key:t,km:0,kwh:5,n:1}],chg,drv:[],batt:[],timezone:'UTC',fuelUsed:false},{lang:'en',fmt,now,hasFuel:false},f,()=>'d');const pill=h.querySelector('.en-dx-cost');return [pill.dataset.dur,pill.dataset.durKind,pill.title];};
    out.held=pd([{s:T0,e:now,live:true,dc:false,active_ms:600000}]);out.plain=pd([{s:T0,e:T0+36e5,dc:false}]);
    return out;
  },COSTS);
  assert.equal(sides.evKm,true,'an electric car shows its cost per km');assert(!/cct-km/.test(sides.phevErr)&&sides.phevErr.includes('<b>—</b>'),'a failed fuel read hides the total and the cost per km');
  assert.deepEqual(sides.load,{error:true});assert.equal(sides.loadEv,null,'an electric car just has no fuel data');
  assert.equal(sides.free,true);assert.equal(sides.zero,true,'a price of 0 on a paid tariff is money, not Free');assert.equal(sides.waiting,true,'recorder-only: Waiting to be archived');assert.equal(sides.batteryOnly,true);
  assert.equal(sides.waitingKm,false,'unarchived charge: cost per km stays hidden');assert.equal(sides.waitingPending,true);
  assert.equal(sides.usage,'2 charges · ≥ 12.5 kWh','profile usage uses the priced energy and marks a lower bound');
  assert.deepEqual(sides.held,['10′','active','Charging time'],'a held live session shows its active time');assert.deepEqual([sides.plain[1],sides.plain[2]],['session','Session duration']);
  const states=await page.evaluate(async()=>{
    const {costState,costStateText,energyChartMarkup,updateCostHeader}=await import('/deepal_companion/frontend/companion-cost-design.js');
    const panel={t:(k,...a)=>k.replace(/\{(\d+)\}/g,(_,i)=>a[i]),_hass:window.testHass,sessionFormat:()=>({number:new Intl.NumberFormat('en'),money:new Intl.NumberFormat('en',{style:'currency',currency:'EUR'}),date:new Intl.DateTimeFormat('en'),time:new Intl.DateTimeFormat('en')})},money=panel.sessionFormat().money;
    const text=s=>costStateText(panel,money,s);
    const kinds=[{sessions:0},{sessions:3,priced:0,unpriced:3},{sessions:3,priced:2,unpriced:1,cost:4.5},{sessions:2,priced:2,free:2,cost:0},{sessions:2,priced:2,free:1,cost:0},{sessions:2,priced:2,free:0,cost:7}].map(s=>[costState(s).kind,text(costState(s))]);
    const foot=(summary)=>{window.__DEEPAL_COMPANION_UI.format(window.testHass);const html=energyChartMarkup(panel,summary,{end:Date.now(),period:7}),d=document.createElement('div');d.innerHTML=html;return d.querySelector('.energy-foot span:last-child').textContent;};
    /* the period's cost card and the all-time line, on the element structure costFrame builds */
    const head=(summary)=>{const d=document.createElement('div');d.innerHTML='<div class="supplied-costs"><div class="cost-kpis">'+['energy','cost','rate','free'].map(k=>'<b data-kpi="'+k+'"></b><small data-kpi-note="'+k+'"></small>').join('')+'</div><div class="cost-design-heading"><b data-energy-total></b><b data-cost-total></b></div></div>';
      updateCostHeader({...panel,shadowRoot:d,dashboardSummary:summary});return {cost:d.querySelector('[data-kpi=cost]').textContent+' '+d.querySelector('[data-kpi-note=cost]').textContent,hidden:d.querySelector('.cost-design-heading').hidden,all:d.querySelector('[data-cost-total]').textContent};};
    const p1={total:9,priced:9,cost:999,unpriced:0,period:{sessions:3,paid_sessions:2,paid_energy:9,free_energy:1,free_sessions:1,unpriced:0,cost:4.5}},p2={total:4,priced:0,cost:0,unpriced:4,period:{sessions:4,paid_sessions:0,free_sessions:0,paid_energy:0,free_energy:0,unpriced:4,cost:0}};
    return {kinds,f1:head(p1),f2:head(p2),feet:[foot(p1),foot(p2)],old:head({total:4,priced:4,cost:9})};
  });
  assert.deepEqual(states.kinds,[['none','—'],['unpriced','—'],['partial','≥ €4.50'],['free','Free charging'],['full','€0.00'],['full','€7.00']],'one cost-state helper: free only when every session is free, a partial total is marked, nothing is 0');
  assert(states.f1.cost.includes('€4.50')&&!states.f1.cost.includes('999'),'the cost card shows the selected period, not all time: '+states.f1.cost);assert(states.f2.cost.includes('—')&&states.f2.cost.includes('4 not priced'),'only unpriced sessions: a dash and the count: '+states.f2.cost);
  assert(states.f1.hidden===false&&states.f1.all.includes('999'),'the all-time line stays while the period holds only some of the charges');assert.equal(states.f2.hidden,true,'the period holds every charge: the same totals are not repeated');assert.equal(states.old.hidden,false,'an answer without a period keeps the all-time line');
  assert(states.feet.every(text=>!/Cost|€|not priced/.test(text)&&/Last updated/.test(text)),'the chart footer does not repeat the cost: '+states.feet);
  console.log('PASS: costs tab totals and currencies, weekly columns, the This month list (Free, Not priced, newest first, no profiles button), and the Per day table.');
  console.log('PASS: HA-zone day boundaries across DST, no browser-time fallback, and aggregate estimate marker.');
  console.log('PASS: odometer split at midnight, session matching, autosave close/conflict/cleanup, cost states, charger vs battery side, active time.');
  /* the daily chart uses ONE energy basis: charger side only when every session shown has it, else battery side for all */
  const chart=await page.evaluate(()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,now=Date.UTC(2026,5,10,12),h=36e5,fmt=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}});
    const series=rows=>{const d=document.createElement('div');d.innerHTML=EN.renderChargingChart(rows,'en',now,{fmt,currency:'EUR'});return JSON.parse(d.querySelector('.cc-charts').dataset.ccSeries).map(x=>x.energy).filter(Boolean);};
    const both=[{s:now-30*h,e:now-29*h,kwh:8,pricing:{energy:10,cost:2}},{s:now-29.5*h,e:now-29*h,kwh:5,pricing:{energy:6,cost:1}}];
    const mixed=[{s:now-30*h,e:now-29*h,kwh:8,pricing:{energy:10,cost:2}},{s:now-29.5*h,e:now-29*h,kwh:5}];
    const batt=[{s:now-30*h,e:now-29*h,kwh:8},{s:now-29.5*h,e:now-29*h,kwh:5}];
    const gaps=[{s:now-30*h,e:now-29*h,kwh:null,pricing:{energy:null}},{s:now-29.5*h,e:now-29*h,kwh:0},{s:now-60*h,e:now-59*h,kwh:4}];
    return {both:series(both),mixed:series(mixed),batt:series(batt),gaps:series(gaps)};
  });
  assert.deepEqual(chart.both,[16],'every session has the charger side: the day is the sum of charger sides');
  assert.deepEqual(chart.mixed,[13],'one session lacks the charger side: the whole day is on the battery side (8+5), never 10+5');
  assert.deepEqual(chart.batt,[13],'battery-side-only days add the battery side');
  assert.deepEqual(chart.gaps,[4],'missing and zero energy add nothing and never become a number');
  console.log('PASS: the daily charging chart keeps one energy basis per chart.');
  /* An amount that includes an estimated cost is marked in the chart tooltips too; receipts, measured and free ones are not. */
  const marks=await page.evaluate(cases=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,F=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}});
    const money=v=>new Intl.NumberFormat('en',{style:'currency',currency:'EUR'}).format(v),ctx={fmt:F,lang:'en',currency:'EUR'},rows=cases.marks_ev.charges;
    const weeks=c=>{const h=document.createElement('div');h.innerHTML=EN.costTimelineTop(c.charges,{month:c.start,next:c.end,fuel:c.fuel,expenses:c.expenses,fm:{money},money},ctx);const g=[...h.querySelectorAll('[data-cct-week]')];
      return {tips:g.map(n=>n.dataset.tip.replace(/^[^·]*· /,'')),heads:g.map(n=>n.querySelector('.tv')?.textContent||''),legend:h.querySelector('.cct-lg .e em').textContent};};
    const now=Date.UTC(2026,0,31,12),d=document.createElement('div');document.body.append(d);
    d.innerHTML=EN.renderChargingChart(rows,'en',now,{fmt:F,currency:'EUR'});
    const titles=[...d.querySelectorAll('rect title')].map(n=>n.textContent).filter(t=>t.includes('€')&&!t.endsWith(': 0 €'));
    d.remove();
    return {ev:weeks(cases.marks_ev),phev:weeks(cases.marks_phev),titles};
  },COSTS);
  assert.deepEqual(marks.ev.tips,['Electricity ≈ €3.00','Electricity €4.00','Electricity Free','Electricity ≈ €3.00 · 1 unpriced','Electricity €0.00']);
  assert.deepEqual(marks.ev.heads,['≈ €3.00','€4.00','Free','≈ €3.00','€0.00']);
  assert.equal(marks.ev.legend,'≈ €10.00');
  assert.ok(marks.phev.tips[0].startsWith('Electricity ≈ €3.00 · Fuel '),'the fuel receipt is not marked: '+marks.phev.tips[0]);
  assert.ok(!marks.phev.tips[0].split('Fuel ')[1].includes('≈'));
  assert.equal(marks.titles.filter(t=>t.includes('≈')).length,2,'the two days with an estimated cost: '+marks.titles.join(' | '));
  assert.ok(marks.titles.some(t=>t.endsWith(': 4 €')),'a measured day stays unmarked');
  console.log('PASS: cost chart tooltips mark estimated amounts only.');
  /* the harness's own expenses_get double must give the backend's answer for the same rows, or it would hide a wrong figure */
  const twin=await page.evaluate(cases=>Object.entries(cases).filter(([name])=>name!=='note').map(([name,c])=>{
    const kept=c.charges.filter(r=>r.s>=c.start&&r.s<c.end),e=c.expenses.electricity,period={sessions:e.sessions,paid_sessions:e.paid_sessions,free_sessions:e.free_sessions,unpriced:e.unpriced,energy:e.energy,paid_energy:e.paid_energy,free_energy:e.free_energy,cost:e.cost,cost_estimated:e.cost_estimated};
    const got=window.__fakeExpenses({start_time:new Date(c.start).toISOString(),end_time:new Date(c.end-1).toISOString()},{period,chart_rows:kept},c.fuel||{available:false},null),pick=x=>[x.total.amount,x.total.unknown,x.total.state,x.total.mixed,x.total.complete,x.fuel?.cost??null];
    return {name,got:pick(got),want:pick(c.expenses)};}),COSTS);
  for(const x of twin)assert.deepEqual(x.got,x.want,'the expenses_get double agrees with the backend: '+x.name);
  console.log('PASS: the expenses_get test double agrees with the backend on '+twin.length+' periods.');
  /* 2.1.4 fuel: fixed range conversion, reconciliation and conservation. */
  const fuel214=await page.evaluate(()=>{
    const E=window.__DEEPAL_COMPANION_ENERGY,H=36e5,D=864e5,T0=Date.UTC(2026,0,1),C={fuel_tank_l:51,fuel_max:940,refuel_source:'volume'};
    const fails=[],check=(name,cond,detail)=>{if(!cond)fails.push(name+(detail?' ('+detail+')':''));};
    const near=(a,b,e=1e-6)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=e;
    const clone=o=>JSON.parse(JSON.stringify(o));
    const drv=(s,km)=>({s,e:s+Math.max(1,km)*60e3,km});
    const rig=(drives,fuel,volume,range,extra)=>{const pow=[],odo=[];let o=1000;for(const d of drives){pow.push([d.s,'on'],[d.e,'off']);odo.push([d.s,o],[d.e,o+d.km]);o+=d.km;}return Object.assign({batt:[[T0-2*H,50],[T0+5*D,45]],ac:[],dc:[],odo,pow,fuel:fuel||[],volume:volume||[],fuelRange:range||[]},extra||{});};
    const rr=(drops,start=500,tStart=T0-2*H)=>{let v=start;const rows=[[tStart,v]];for(const [t,k] of drops)for(let i=0;i<k;i++){v-=1;rows.push([t+i*1000,v]);}return rows;};
    const run=(raw,cfg=C,now=T0+3*D,t0=T0,nDays=4,tz='UTC')=>{raw.cfg=cfg;E.fuelLitres(raw,cfg);return E.model(raw,now,18.4,t0,nDays,true,tz);};
    /* 1 fixed coefficient (51 L, 940 km) and 4 km provisional */
    const d1=drv(T0+8*H,4),r1=rr([[d1.s+1000,4]]);
    let m=run(rig([d1],[],[[T0-2*H,25]],r1),C,T0+12*H,T0,1);
    check('1 fixed coefficient',near(E.fuelSettings(C).k0,51/940)&&near(E.fuelSettings(C).k0,0.05425531914893617,1e-12)&&near(m.days[0].fuel,4*51/940)&&m.days[0].fuelEstimated&&m.days[0].fuelProvisional);
    /* 2 different capacity/range; 3 automatic defaults; 4 invalid config */
    const c2={fuel_tank_l:60,fuel_max:800,refuel_source:'volume'},d2=drv(T0+8*H,10),r2=rr([[d2.s+1000,10]]);
    m=run(rig([d2],[],[[T0-2*H,25]],r2),c2,T0+12*H,T0,1);
    check('2 capacities',near(E.fuelSettings(c2).k0,60/800)&&near(m.days[0].fuel,10*60/800));
    const s0=E.fuelSettings({}),s0b=E.fuelSettings({fuel_tank_l:'',fuel_max:0});
    check('3 auto defaults',s0.tank===51&&s0.fullRange===940&&near(s0.k0,51/940)&&s0b.tank===51&&s0b.fullRange===940);
    const inv=[5,19,121,'x',null,Infinity,NaN];
    check('4 invalid config',inv.every(v=>{const s=E.fuelSettings({fuel_tank_l:v,fuel_max:-3});return s.tank===51&&s.fullRange===940&&near(s.k0,51/940);})&&E.fuelSettings({fuel_tank_l:20}).tank===20&&E.fuelSettings({fuel_tank_l:120}).tank===120);
    /* 4b the same car with its odometer and petrol range in miles: the same litres, the distance in miles */
    const mk=0.621371192,rm=r2.map(([t,v])=>[t,v*mk]),inMi=rig([d2],[],[[T0-2*H,25]],rm,{k:{odo:mk,range:mk}});inMi.odo=inMi.odo.map(([t,v])=>[t,v*mk]);
    const mm=run(inMi,c2,T0+12*H,T0,1);
    check('4b miles',near(mm.days[0].fuel,m.days[0].fuel,1e-6)&&near(mm.days[0].km,m.days[0].km*mk,1e-6)&&near(E.fuelSettings({},mk).fullRange,940*mk)&&near(E.fuelSettings({},mk).k0,51/(940*mk)),mm.days[0].fuel+' '+mm.days[0].km+' '+m.days[0].km);
    /* 5 small 1 km decrease before any quantity step */
    const d5=drv(T0+8*H,20),r5=rr([[d5.s+1000,1]]);
    m=run(rig([d5],[],[[T0-2*H,25]],r5),C,T0+12*H,T0,1);
    check('5 small step',near(m.days[0].fuel,51/940)&&m.days[0].fuelProvisional&&m.fuelModel.acceptedTotal===0&&m.fuelModel.allocatedTotal===0&&m.fuelModel.unallocated===0);
    /* 6 multi-day provisional */
    const d6=[drv(T0+8*H,4),drv(T0+D+8*H,6)];
    m=run(rig(d6,[],[[T0-2*H,25]],rr([[d6[0].s+1000,4],[d6[1].s+1000,6]])),C,T0+D+12*H,T0,2);
    check('6 multi-day provisional',near(m.days[0].fuel,4*51/940)&&near(m.days[1].fuel,6*51/940)&&near(m.fuelModel.openProvisional,10*51/940)&&m.days.every(x=>x.fuelProvisional));
    /* 7 exact proportional reconciliation of 1 L across 4/6/10 km */
    const d7=[drv(T0+8*H,4),drv(T0+D+8*H,6),drv(T0+2*D+8*H,10)],drop7=T0+2*D+12*H;
    const raw7=rig(d7,[],[[T0-2*H,25],[drop7,24]],rr([[d7[0].s+1000,4],[d7[1].s+1000,6],[d7[2].s+1000,10]]));
    m=run(clone(raw7),C,drop7+H,T0,3);
    check('7 reconciliation',near(m.days[0].fuel,.2)&&near(m.days[1].fuel,.3)&&near(m.days[2].fuel,.5)&&near(m.fuelModel.allocatedTotal,1)&&m.fuelModel.unallocated===0&&m.days.every(x=>x.fuelReconciled&&!x.fuelProvisional));
    /* 8 replacement not addition */
    const pre7=rig(d7,[],[[T0-2*H,25]],rr([[d7[0].s+1000,4],[d7[1].s+1000,6],[d7[2].s+1000,10]]));
    const open7=run(clone(pre7),C,T0+2*D+9*H,T0,3),close7=run(clone(raw7),C,drop7+H,T0,3);
    check('8 replacement',near(open7.fuelModel.openProvisional,1)&&near(open7.days.reduce((a,x)=>a+x.fuel,0),1)&&near(close7.days[0].fuel,.2)&&near(close7.days[1].fuel,.3)&&near(close7.days[2].fuel,.5)&&near(close7.fuelModel.openProvisional,0)&&near(close7.days.reduce((a,x)=>a+x.fuel,0),1));
    /* 9 multiple consecutive intervals */
    const d9=[drv(T0+8*H,4),drv(T0+D+8*H,6),drv(T0+2*D+8*H,4),drv(T0+3*D+8*H,6)],dropA=T0+2*D+12*H,dropB=T0+3*D+12*H;
    const raw9=rig(d9,[],[[T0-2*H,25],[dropA,24],[dropB,23]],rr([[d9[0].s+1000,4],[d9[1].s+1000,6],[d9[2].s+1000,4],[d9[3].s+1000,6]]));
    m=run(clone(raw9),C,dropB+H,T0,4);
    check('9 consecutive intervals',near(m.fuelModel.acceptedTotal,2)&&near(m.fuelModel.allocatedTotal,2)&&m.fuelModel.unallocated===0&&m.fuelModel.intervals.length===2&&near(m.days[0].fuel,4/14)&&near(m.days[1].fuel,6/14)&&near(m.days[2].fuel,4/14)&&near(m.days[3].fuel,1)&&m.fuelModel.intervals.every(it=>near(Object.values(it.allocated).reduce((a,v)=>a+v,0)+it.unallocated,it.drop)));
    /* 10 volume/level disagreement: volume is authoritative */
    const d10=drv(T0+8*H,10),raw10=rig([d10],[[T0-2*H,100],[d10.e,88]],[[T0-2*H,25],[d10.e,24]],[]);
    m=run(clone(raw10),C,T0+12*H,T0,1);
    check('10 volume authoritative',near(m.fuelModel.acceptedTotal,1)&&near(m.days[0].fuel,1)&&m.fuelModel.source==='volume'&&!m.fuelModel.estimated);
    /* 11 temporary source outage: level never replaces volume mid-series */
    const d11=drv(T0+8*H,10),raw11=rig([d11],[[T0-2*H,55],[T0+9*H,45]],[[T0-2*H,25],[T0+8*H+5*60e3,'unavailable'],[T0+9*H,'unknown'],[T0+12*H,24]],rr([[d11.s+1000,10]]));
    m=run(clone(raw11),C,T0+13*H,T0,1);
    check('11 source outage',near(m.fuelModel.acceptedTotal,1)&&near(m.fuelModel.allocatedTotal,1)&&near(m.days[0].fuel,1)&&m.fuelModel.source==='volume');
    /* 12 return to primary source: no double count */
    const d12a=drv(T0+8*H,10),d12b=drv(T0+D+8*H,10),raw12=rig([d12a,d12b],[[T0-2*H,55],[T0+9*H,45]],[[T0-2*H,25],[T0+8*H+5*60e3,'unavailable'],[T0+12*H,24],[T0+D+12*H,23]],rr([[d12a.s+1000,10],[d12b.s+1000,10]]));
    m=run(clone(raw12),C,T0+D+13*H,T0,2);
    check('12 return source',near(m.fuelModel.acceptedTotal,2)&&near(m.fuelModel.allocatedTotal,2)&&m.fuelModel.unallocated===0&&near(m.days[0].fuel,1)&&near(m.days[1].fuel,1));
    /* 13 explicit level configuration */
    const d13=drv(T0+8*H,10),raw13=rig([d13],[[T0-2*H,100],[d13.e,88]],[[T0-2*H,25],[d13.e,24]],[]);
    m=run(clone(raw13),{...C,refuel_source:'level'},T0+12*H,T0,1);
    check('13 explicit level',near(m.fuelModel.acceptedTotal,6.12)&&near(m.days[0].fuel,6.12)&&m.fuelModel.source==='level'&&near(m.fuelModel.quantum,.51)&&!m.fuelModel.estimated);
    /* 14 source join adds nothing, no double count */
    const raw14=rig([{s:T0+6*H,e:T0+11*H,km:30}],[[T0-2*H,100],[T0+7*H,94]],[[T0+8*H,25],[T0+10*H,24]],[]);
    m=run(clone(raw14),C,T0+12*H,T0,1);
    check('14 source transition',near(m.fuelModel.acceptedTotal,4.06)&&near(m.days[0].fuel,4.06)&&m.fuelModel.unallocated===0);
    /* 15 refuelling boundaries, range rise, unresolved pre-refuel estimate */
    const d15a={s:T0+11*H,e:T0+13*H,km:20},d15b=drv(T0+D+8*H,10);
    const r15=[[T0-2*H,500]];let v15=500;
    for(let i=0;i<4;i++){v15--;r15.push([T0+11*H+10*60e3+i*1000,v15]);}
    for(let i=0;i<2;i++){v15--;r15.push([T0+11*H+40*60e3+i*1000,v15]);}
    r15.push([T0+18*H,600]);v15=600;
    for(let i=0;i<6;i++){v15--;r15.push([T0+D+8*H+60e3+i*1000,v15]);}
    const raw15=rig([d15a,d15b],[],[[T0-2*H,25],[T0+11*H+30*60e3,24],[T0+18*H,40],[T0+D+12*H,39]],r15);
    m=run(clone(raw15),C,T0+D+13*H,T0,2);
    check('15 refuelling',near(m.fuelModel.acceptedTotal,2)&&near(m.fuelModel.allocatedTotal,2)&&m.fuelModel.unallocated===0&&near(m.days[0].fuel,1)&&near(m.days[1].fuel,1)&&near(m.fuelModel.provisionalTotal,2*51/940)&&near(m.fuelModel.openProvisional,0)&&m.fuelModel.intervals.length===2);
    /* 16 range increase ignored; 17 fluctuations only count new lows */
    const d16=drv(T0+8*H,20),raw16=rig([d16],[],[[T0-2*H,25]],[[T0-2*H,500],[T0+8*H+5*60e3,520],[T0+8*H+10*60e3,510],[T0+8*H+15*60e3,499]]);
    m=run(clone(raw16),C,T0+12*H,T0,1);
    check('16 range increase',m.fuelModel.steps.length===1&&near(m.days[0].fuel,51/940)&&near(m.fuelModel.openProvisional,51/940));
    const d17=drv(T0+8*H,20),raw17=rig([d17],[],[[T0-2*H,25]],[[T0-2*H,500],[T0+8*H+2*60e3,498],[T0+8*H+5*60e3,500],[T0+8*H+8*60e3,498],[T0+8*H+11*60e3,497]]);
    m=run(clone(raw17),C,T0+12*H,T0,1);
    check('17 fluctuations',near(m.days[0].fuel,3*51/940)&&near(m.fuelModel.openProvisional,3*51/940));
    /* 18 parked range decrease ignored */
    const raw18=rig([drv(T0+8*H,10)],[],[[T0-2*H,25]],[[T0-2*H,500],[T0+12*H,480]]);
    m=run(clone(raw18),C,T0+13*H,T0,1);
    check('18 parked decrease',m.fuelModel.steps.length===0&&m.fuelModel.provisionalTotal===0&&!m.fuelUsed&&m.days[0].fuel===0);
    /* 19 electric-only drive: no range decrease, no allocation; 22 no eligible range decrease */
    const d19=drv(T0+8*H,15),raw19=rig([d19],[],[[T0-2*H,25],[T0+12*H,24]],[[T0-2*H,500]]);
    m=run(clone(raw19),C,T0+13*H,T0,1);
    check('19/22 no range decrease',m.fuelModel.steps.length===0&&near(m.fuelModel.acceptedTotal,1)&&m.fuelModel.allocatedTotal===0&&near(m.fuelModel.unallocated,1)&&m.days[0].fuel===0&&m.fuelModel.intervals[0].reason==='no_range_decrease');
    /* 20 delayed quantity observation closes the interval normally */
    const d20=[drv(T0+8*H,4),drv(T0+D+8*H,6)],raw20=rig(d20,[],[[T0-2*H,25],[T0+2*D+12*H,24]],rr([[d20[0].s+1000,4],[d20[1].s+1000,6]]));
    m=run(clone(raw20),C,T0+2*D+13*H,T0,3);
    check('20 delayed quantity',near(m.fuelModel.acceptedTotal,1)&&near(m.fuelModel.allocatedTotal,1)&&m.fuelModel.unallocated===0&&near(m.days[0].fuel,.4)&&near(m.days[1].fuel,.6)&&m.days[2].fuel===0);
    /* 21 accepted depletion outside a drive window is retained unallocated */
    const raw21=rig([drv(T0+8*H,30)],[],[[T0-2*H,25],[T0+12*H,24]],[]);
    m=run(clone(raw21),C,T0+13*H,T0,1);
    check('21 outside drive',near(m.fuelModel.acceptedTotal,1)&&near(m.fuelModel.unallocated,1)&&near(m.fuelModel.unallocatedInPeriod,1)&&m.fuelModel.allocatedTotal===0&&m.days[0].fuel===0);
    /* 23 partial range coverage: whole drop stays unallocated */
    const d23=drv(T0+8*H,10),raw23=rig([d23],[],[[T0-2*H,25],[T0+12*H,24]],[[T0+8*H+60e3,500],[T0+8*H+120e3,499]]);
    m=run(clone(raw23),C,T0+13*H,T0,1);
    check('23 partial coverage',near(m.fuelModel.unallocated,1)&&m.fuelModel.allocatedTotal===0&&m.fuelModel.partialCoverage&&m.days[0].fuel===0&&m.fuelModel.intervals[0].reason==='partial_range_coverage');
    /* 24 no historical range coverage falls back to legacy quantity attribution */
    const d24=drv(T0+8*H,10),raw24=rig([d24],[],[[T0-2*H,25],[T0+8*H+5*60e3,24]],[]);
    m=run(clone(raw24),C,T0+12*H,T0,1);
    check('24 legacy fallback',near(m.days[0].fuel,1)&&near(m.fuelModel.allocatedTotal,1)&&m.fuelModel.unallocated===0&&!m.fuelModel.estimated);
    /* 25 missing/unavailable states stay harmless and finite */
    const raw25=rig([drv(T0+8*H,10)],[[T0-2*H,'unknown'],[T0-1*H,'unavailable'],[T0+8*H+5*60e3,50]],[[T0-2*H,'unavailable'],[T0-1*H,'unknown'],[T0+8*H+5*60e3,'24']],[[T0-2*H,'unavailable'],[T0+8*H+5*60e3,500]]);
    m=run(clone(raw25),C,T0+13*H,T0,1);
    check('25 missing states',m.days[0].fuel===0&&!m.fuelUsed&&m.days.every(d=>Number.isFinite(d.fuel)&&d.fuel>=0)&&[m.fuelModel.acceptedTotal,m.fuelModel.allocatedTotal,m.fuelModel.unallocated,m.fuelModel.provisionalTotal].every(Number.isFinite));
    return fails;
  });
  assert.deepEqual(fuel214,[],'2.1.4 fuel model: '+fuel214.join('; '));
  console.log('PASS: 2.1.4 fuel model core scenarios (coefficient, capacity, reconciliation, source safety, coverage, conservation).');
  const fuel214b=await page.evaluate(()=>{
    const E=window.__DEEPAL_COMPANION_ENERGY,H=36e5,D=864e5,T0=Date.UTC(2026,0,1),C={fuel_tank_l:51,fuel_max:940,refuel_source:'volume'};
    const fails=[],check=(name,cond,detail)=>{if(!cond)fails.push(name+(detail?' ('+detail+')':''));};
    const near=(a,b,e=1e-6)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=e;
    const clone=o=>JSON.parse(JSON.stringify(o));
    const drv=(s,km)=>({s,e:s+Math.max(1,km)*60e3,km});
    const rig=(drives,fuel,volume,range,extra)=>{const pow=[],odo=[];let o=1000;for(const d of drives){pow.push([d.s,'on'],[d.e,'off']);odo.push([d.s,o],[d.e,o+d.km]);o+=d.km;}return Object.assign({batt:[[T0-2*H,50],[T0+5*D,45]],ac:[],dc:[],odo,pow,fuel:fuel||[],volume:volume||[],fuelRange:range||[]},extra||{});};
    const rr=(drops,start=500,tStart=T0-2*H)=>{let v=start;const rows=[[tStart,v]];for(const [t,k] of drops)for(let i=0;i<k;i++){v-=1;rows.push([t+i*1000,v]);}return rows;};
    const run=(raw,cfg=C,now=T0+3*D,t0=T0,nDays=4,tz='UTC')=>{raw.cfg=cfg;E.fuelLitres(raw,cfg);return E.model(raw,now,18.4,t0,nDays,true,tz);};
    /* 26 fuel-level zero glitch */
    const d26=drv(T0+8*H,40),raw26=rig([d26],[[T0-2*H,50],[T0+8*H,0],[T0+8*H+2*60e3,50],[T0+8*H+30*60e3,48]],[],[]);
    let m=run(clone(raw26),{...C,refuel_source:'level'},T0+12*H,T0,1);
    check('26 zero glitch',near(m.fuelModel.acceptedTotal,1.02)&&near(m.days[0].fuel,1.02)&&m.fuelModel.source==='level');
    /* 27/28 numeric-equivalent duplicates and repeated states count once */
    const d27=drv(T0+8*H,10),st27=T0+8*H+5*60e3,raw27=rig([d27],[],[[T0-2*H,25],[T0-2*H,'25.0'],[T0+8*H,25],[T0+8*H,'25.00'],[T0+12*H,24],[T0+12*H,'24.0']],[[T0-2*H,500],[T0-2*H,'500'],[st27,499],[st27,'499']]);
    m=run(clone(raw27),C,T0+13*H,T0,1);
    check('27/28 duplicates',near(m.fuelModel.acceptedTotal,1)&&m.fuelModel.steps.length===1&&near(m.days[0].fuel,1)&&near(m.fuelModel.allocatedTotal,1));
    /* 29 sparse/compressed change-only archive readings cover the open interval */
    const d29=drv(T0+8*H,10),raw29=rig([d29],[],[[T0-2*H,25],[T0+12*H,24]],[[T0-2*H,500],[T0+8*H+5*60e3,499]]);
    m=run(clone(raw29),C,T0+2*D,T0,1);
    check('29 compressed sparse',near(m.fuelModel.acceptedTotal,1)&&near(m.fuelModel.allocatedTotal,1)&&near(m.days[0].fuel,1)&&m.fuelModel.steps.length===1);
    /* 30 a range gap that comes back with another value outside every drive is lost coverage: the interval stays unallocated */
    const d30=drv(T0+8*H,10),raw30=rig([d30],[],[[T0-2*H,25],[T0+12*H,24]],[[T0-2*H,500],[T0+8*H+3*60e3,'unavailable'],[T0+8*H+4*60e3,498],[T0+8*H+6*60e3,497]]);
    m=run(clone(raw30),C,T0+13*H,T0,1);
    check('30 reading exclusion',near(m.fuelModel.unallocated,1)&&m.fuelModel.allocatedTotal===0&&m.fuelModel.partialCoverage&&m.days[0].fuel===0);
    /* 31 trip and range steps crossing midnight */
    const s31=T0+23*H+50*60e3,d31={s:s31,e:T0+D+10*60e3,km:20},r31=[[T0-2*H,500]];let v31=500;
    for(let i=0;i<5;i++){v31--;r31.push([s31+2*60e3+i*1000,v31]);}
    for(let i=0;i<5;i++){v31--;r31.push([T0+D+5*60e3+i*1000,v31]);}
    const raw31=rig([d31],[],[[T0-2*H,25],[T0+D+20*60e3,24]],r31);
    m=run(clone(raw31),C,T0+D+30*60e3,T0,2);
    check('31 midnight',near(m.days[0].fuel,.5)&&near(m.days[1].fuel,.5)&&near(m.days[0].fuel+m.days[1].fuel,1)&&m.days[0].key===T0&&m.days[1].key===T0+D);
    /* 32 HA time zone and DST day boundaries */
    const tz='Europe/Athens',now32=Date.UTC(2026,9,25,12),t32=E.periodDayStart(-1,tz,now32),ds32=Date.UTC(2026,9,24,20,50),d32={s:ds32,e:Date.UTC(2026,9,24,21,20),km:20},r32=[[t32-2*H,500]];let v32=500;
    for(let i=0;i<5;i++){v32--;r32.push([ds32+2*60e3+i*1000,v32]);}
    for(let i=0;i<5;i++){v32--;r32.push([Date.UTC(2026,9,24,21,5)+i*1000,v32]);}
    const raw32=rig([d32],[],[[t32-2*H,25],[Date.UTC(2026,9,24,21,30),24]],r32);
    m=run(clone(raw32),C,now32,t32,2,tz);
    check('32 timezone/DST',near(m.days[0].fuel,.5)&&near(m.days[1].fuel,.5)&&m.days[0].key===t32&&m.days[1].key===E.periodDayStart(0,tz,now32)&&near((E.periodDayStart(1,tz,now32)-E.periodDayStart(0,tz,now32))/H,25));
    /* 46 the brief "unavailable" of a restart returns the same range: nothing was missed, the litre is still allocated */
    const d46=[drv(T0+8*H,4),drv(T0+D+8*H,6)],raw46=rig(d46,[],[[T0-2*H,25],[T0+D+12*H,24]],[[T0-2*H,500],[d46[0].s+1000,496],[T0+20*H,'unavailable'],[T0+20*H+2000,496],[d46[1].s+1000,490],[T0+D+10*H,'unavailable'],[T0+D+10*H+2000,490]]);
    m=run(clone(raw46),C,T0+D+13*H,T0,2);
    check('46 range blip',near(m.fuelModel.allocatedTotal,1)&&m.fuelModel.unallocated===0&&!m.fuelModel.partialCoverage&&near(m.days[0].fuel,.4)&&near(m.days[1].fuel,.6));
    /* 47 an unchanged quantity is not an outage: history holds only changes, so estimates go on for days */
    const d47=[0,4,7].map((n)=>drv(T0+n*D+8*H,4)),rr47=rr(d47.map((x)=>[x.s+1000,4]));
    m=run(rig(d47,[],[[T0-2*H,25]],rr47),C,T0+7*D+12*H,T0,8);
    check('47 unchanged for a week',[0,4,7].every((n)=>near(m.days[n].fuel,4*51/940))&&!m.fuelModel.provisionalOverflow);
    /* 48 a quantity sensor unavailable for over 72 hours stops the estimate, and it resumes when the sensor returns */
    m=run(rig(d47,[],[[T0-2*H,25],[T0+9*H,'unavailable']],rr47),C,T0+7*D+12*H,T0,8);
    check('48 long outage',near(m.days[0].fuel,4*51/940)&&m.days[4].fuel===0&&m.days[7].fuel===0&&m.fuelModel.provisionalOverflow&&m.fuelModel.incomplete);
    m=run(rig(d47,[],[[T0-2*H,25],[T0+9*H,'unavailable'],[T0+6*D,25]],rr47),C,T0+7*D+12*H,T0,8);
    check('48 reconnect',m.days[4].fuel===0&&near(m.days[7].fuel,4*51/940));/* the day inside the outage stays unestimated */
    /* 49 the late accepted drop after those days reconciles all of them */
    m=run(rig(d47,[],[[T0-2*H,25],[T0+7*D+10*H,24]],rr47),C,T0+7*D+12*H,T0,8);
    check('49 delayed drop',[0,4,7].every((n)=>near(m.days[n].fuel,1/3))&&near(m.fuelModel.allocatedTotal,1)&&m.fuelModel.unallocated===0);
    /* 50 the volume sensor drops out while the level reads 46 % (23.46 L), then returns at 23 L: no consumption is invented; a real drop counts once */
    const d50=drv(T0+8*H,10),lv50=[[T0-2*H,46],[T0+9*H,46]],out50=(after)=>rig([d50],lv50,[[T0-2*H,23],[T0+9*H,'unavailable'],[T0+11*H,after]],rr([[d50.s+1000,10]]));
    m=run(out50(23),C,T0+12*H,T0,1);
    check('50 no artificial consumption',m.fuelModel.acceptedTotal===0&&m.fuelModel.unallocated===0&&m.fuelModel.source==='volume');
    m=run(out50(22),C,T0+12*H,T0,1);
    check('50 drop during outage',near(m.fuelModel.acceptedTotal,1)&&near(m.fuelModel.allocatedTotal+m.fuelModel.unallocated,1));
    /* 51 the context request never exceeds what the archive serves, and an ordinary period still reads through now */
    const real51=T0+800*D,old51=E.fuelCtxWindow(T0,180,real51),new51=E.fuelCtxWindow(real51-7*D,30,real51);
    check('51 request span',(old51.end-old51.start)/D===365&&old51.end>T0+31*D&&new51.end===real51);
    /* 52 mixed driving: the rate is litres over odometer kilometres, never over the range decrease */
    for(const [km,rk] of [[100,10],[100,30],[100,100],[4,1],[4,4]]){const x=drv(T0+8*H,km);m=run(rig([x],[],[[T0-2*H,25]],rr([[x.s+1000,rk]])),C,T0+12*H,T0,1);
      check('52 mixed '+km+'/'+rk,near(m.days[0].km,km)&&near(m.days[0].fuel,Math.min(1,rk*51/940)));}
    const d53=drv(T0+8*H,100);m=run(rig([d53],[],[[T0-2*H,25],[T0+12*H,20]],rr([[d53.s+1000,100]])),C,T0+13*H,T0,1);
    check('52 reconciled beyond the bound',near(m.days[0].fuel,5)&&m.fuelModel.unallocated===0);
    /* 53 electric, petrol and mixed trips across days close together; a trip end finalizes nothing, and electricity stays */
    const d54=[drv(T0+8*H,40),drv(T0+D+8*H,25),drv(T0+2*D+8*H,10)],raw54=rig(d54,[],[[T0-2*H,25],[T0+2*D+20*H,24]],rr([[d54[0].s+1000,6],[d54[2].s+1000,4]]),{batt:[[T0+7*H,80],[d54[0].s+5*60e3,76],[d54[0].e,76]]});
    m=run(raw54,C,T0+2*D+22*H,T0,3);
    check('53 across trips and days',near(m.days[0].fuel,.6)&&m.days[1].fuel===0&&near(m.days[2].fuel,.4)&&near(m.fuelModel.allocatedTotal,1)&&near(m.days[0].batteryUsed,4*18.4/100)&&near(m.days[0].km,40));
    /* shared sequence for 33-35 */
    const d9=[drv(T0+8*H,4),drv(T0+D+8*H,6),drv(T0+2*D+8*H,4),drv(T0+3*D+8*H,6)],dropA=T0+2*D+12*H,dropB=T0+3*D+12*H;
    const raw9=rig(d9,[],[[T0-2*H,25],[dropA,24],[dropB,23]],rr([[d9[0].s+1000,4],[d9[1].s+1000,6],[d9[2].s+1000,4],[d9[3].s+1000,6]]));
    const nowF=dropB+H,mFull=run(clone(raw9),C,nowF,T0,4),mWeek=run(clone(raw9),C,nowF,T0+2*D,2),mCust=run(clone(raw9),C,nowF,T0+2*D,1);
    const ctxFull=clone(raw9);ctxFull.cfg=C;ctxFull.fuelRangeEnd=nowF;E.fuelLitres(ctxFull,C);
    const disp={batt:[[T0-2*H,50],[nowF,45]],ac:[],dc:[],odo:[],pow:[],fuel:[],volume:[],cfg:C,fuelCtx:ctxFull};
    const mDisp=E.model(disp,nowF,18.4,T0+2*D,2,true,'UTC');
    const rawHist=clone(raw9);rawHist.fuelRangeEnd=nowF;const mHist=run(rawHist,C,T0+2*D-1,T0,2);
    /* 33 weekly/monthly/custom/display-context consistency */
    check('33 period consistency',near(mFull.days[2].fuel,4/14)&&near(mFull.days[3].fuel,1)&&near(mWeek.days[0].fuel,mFull.days[2].fuel)&&near(mWeek.days[1].fuel,mFull.days[3].fuel)&&near(mCust.days[0].fuel,mFull.days[2].fuel)&&near(mDisp.days[0].fuel,mFull.days[2].fuel)&&near(mDisp.days[1].fuel,mFull.days[3].fuel)&&mDisp.days[0].fuelReconciled);
    /* 34 period beginning inside an open interval keeps the full interval allocation */
    check('34 period inside interval',near(mCust.days[0].fuel,4/14)&&near(mFull.days[1].fuel,6/14));
    /* 35 historical period ending before interval closure is finalized by later readings */
    check('35 historical before closure',near(mHist.days[0].fuel,4/14)&&near(mHist.days[1].fuel,6/14)&&mHist.days.every(d=>d.fuelReconciled&&!d.fuelProvisional));
    /* 36 provisional bound (volume 1 L, level tank/100) */
    const d36=drv(T0+8*H,100),r36=rr([[d36.s+1000,100]]),raw36=rig([d36],[],[[T0-2*H,25]],r36);
    m=run(clone(raw36),C,T0+12*H,T0,1);
    check('36 bound volume',near(m.fuelModel.provisionalTotal,1)&&m.fuelModel.provisionalOverflow&&m.fuelModel.awaiting&&!m.fuelModel.incomplete&&near(m.days[0].fuel,1)&&m.fuelModel.acceptedTotal===0&&m.fuelModel.unallocated===0);
    const raw36b=rig([d36],[[T0-2*H,100]],[],r36);
    m=run(clone(raw36b),{...C,refuel_source:'level'},T0+12*H,T0,1);
    check('36 bound level',near(m.fuelModel.quantum,.51)&&near(m.fuelModel.provisionalTotal,.51)&&m.fuelModel.provisionalOverflow&&near(m.days[0].fuel,.51));
    /* 37 BEV without fuel entities */
    const bev={batt:[[T0-2*H,50],[T0+8*H+30*60e3,45],[T0+12*H,45]],ac:[[T0+10*H,8],[T0+11*H,0]],dc:[],odo:[[T0+8*H,1000],[T0+9*H,1020]],pow:[[T0+8*H,'on'],[T0+9*H,'off']],fuel:[],volume:[],fuelRange:[]};
    m=run(clone(bev),C,T0+12*H,T0,1);
    check('37 BEV unchanged',!m.fuelUsed&&m.days[0].fuel===0&&!m.fuelModel.estimated&&m.fuelModel.acceptedTotal===0&&m.fuelModel.provisionalTotal===0&&m.days[0].batteryUsed>0);
    /* 38 isolated vehicle histories do not contaminate each other */
    const d7=[drv(T0+8*H,4),drv(T0+D+8*H,6),drv(T0+2*D+8*H,10)],drop7=T0+2*D+12*H,raw7=rig(d7,[],[[T0-2*H,25],[drop7,24]],rr([[d7[0].s+1000,4],[d7[1].s+1000,6],[d7[2].s+1000,10]]));
    const isoA=run(clone(raw7),C,drop7+H,T0,3),isoB=run(clone(raw16=rig([drv(T0+8*H,20)],[],[[T0-2*H,25]],[[T0-2*H,500],[T0+8*H+5*60e3,499]])),c2={fuel_tank_l:60,fuel_max:800,refuel_source:'volume'},T0+12*H,T0,1),isoA2=run(clone(raw7),C,drop7+H,T0,3);
    check('38 isolation',near(isoA.days[0].fuel,.2)&&near(isoB.days[0].fuel,60/800)&&near(isoA2.days[2].fuel,.5)&&isoB.fuelModel.steps.length===1);
    /* 42 electrical and charging calculations are unchanged by fuel range */
    const d42=drv(T0+8*H,20),ex42={batt:[[T0+7*H,60],[T0+8*H+30*60e3,50],[T0+9*H,48]],ac:[[T0+10*H,8],[T0+11*H,0]],dc:[]};
    const raw42R=rig([d42],[],[[T0-2*H,25],[T0+12*H,24]],rr([[d42.s+1000,4]]),clone(ex42)),raw42L=rig([d42],[],[[T0-2*H,25],[T0+12*H,24]],null,clone(ex42));delete raw42L.fuelRange;
    const eR=run(clone(raw42R),C,T0+12*H,T0,1),eL=run(clone(raw42L),C,T0+12*H,T0,1);
    const elec=x=>x.map(d=>[d.km,d.batteryUsed||0,d.kwh,d.n]);
    check('42 electrical unchanged',JSON.stringify(elec(eR.days))===JSON.stringify(elec(eL.days))&&JSON.stringify(eR.chg)===JSON.stringify(eL.chg)&&eR.days[0].batteryUsed>0&&near(eR.days[0].fuel,1)&&eL.days[0].fuel===0);
    /* 45 no NaN, Infinity or negative values in the model outputs */
    const models=[mFull,mWeek,mCust,mDisp,mHist,isoA,isoB,eR,eL];
    check('45 finite values',models.every(mm=>mm.days.every(d=>Number.isFinite(d.fuel)&&d.fuel>=0&&Number.isFinite(d.km)&&d.km>=0)&&[mm.fuelModel.acceptedTotal,mm.fuelModel.allocatedTotal,mm.fuelModel.unallocated,mm.fuelModel.provisionalTotal,mm.fuelModel.openProvisional].every(v=>Number.isFinite(v)&&v>=0)));
    return fails;
  });
  assert.deepEqual(fuel214b,[],'2.1.4 fuel model edge scenarios: '+fuel214b.join('; '));
  console.log('PASS: 2.1.4 fuel model edge scenarios (glitches, duplicates, archive overlap, midnight/DST, period consistency, bounds, BEV, isolation, electrical invariants).');
  /* 2.1.4 fuel warnings: only an unresolved interval that reaches the shown period is reported; the lookback never leaks into it. */
  const fuel214w=await page.evaluate(()=>{
    const E=window.__DEEPAL_COMPANION_ENERGY,UI=window.__DEEPAL_COMPANION_UI,H=36e5,D=864e5,T0=Date.UTC(2026,0,1),B=T0+25*D,C={fuel_tank_l:51,fuel_max:940,refuel_source:'volume'};
    const fails=[],check=(name,cond,detail)=>{if(!cond)fails.push(name+(detail?' ('+detail+')':''));};
    const near=(a,b,e=1e-9)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=e;
    const clone=o=>JSON.parse(JSON.stringify(o));
    const drv=(s,km)=>({s,e:s+Math.max(1,km)*60e3,km});
    const rig=(drives,volume,range,extra)=>{const pow=[],odo=[];let o=1000;for(const d of drives){pow.push([d.s,'on'],[d.e,'off']);odo.push([d.s,o],[d.e,o+d.km]);o+=d.km;}return Object.assign({batt:[[T0-2*H,50],[T0+60*D,45]],ac:[],dc:[],odo,pow,fuel:[],volume:volume||[],fuelRange:range||[]},extra||{});};
    const steps=(at,from,k)=>Array.from({length:k},(_,i)=>[at+i*1000,from-1-i]);
    const run=(raw,t0,n,now)=>{const r=clone(raw);r.cfg=C;E.fuelLitres(r,C);return E.model(r,now,18.4,t0,n,true,'UTC');};
    const fmt=UI.format({locale:{language:'en',number_format:'decimal_comma',time_zone:'server'},config:{time_zone:'UTC',currency:'EUR'}}),f=(n,d)=>new Intl.NumberFormat(fmt.numberLocale,{maximumFractionDigits:d,minimumFractionDigits:d}).format(n);
    const note=(m,now)=>{const h=document.createElement('div');h.innerHTML=E.perDayTable(m,{lang:'en',fmt,now,hasFuel:true},f,()=>'d');const p=h.querySelector('.en-fuel-incomplete');return p?(p.textContent.includes('sensor data is missing')?'missing':p.textContent.includes('awaiting updated fuel readings')?'awaiting':p.textContent):'';};
    const is=(name,raw,t0,n,now,want)=>{const m=run(raw,t0,n,now),got=note(m,now);check(name,got===want,'got '+(got||'none'));return m;};
    /* a volume outage of over 72 h (Jan 26 to Feb 1) loses the Jan 30 range steps; a refill on Feb 2 cuts that interval; Feb 4 is complete */
    const gd=[drv(B+8*H,4),drv(B+4*D+8*H,4),drv(B+9*D+8*H,10)],gap=rig(gd,[[B-2*H,25],[B+9*H,'unavailable'],[B+6*D,25],[B+7*D,40],[B+9*D+12*H,39]],
      [[B-2*H,500],...steps(gd[0].s+1000,500,4),...steps(gd[1].s+1000,496,4),[B+7*D,900],...steps(gd[2].s+1000,900,10)]),now=B+12*D;
    const clean=is('1 unrelated historical gap',gap,B+9*D,3,now,'');
    is('2 gap before the period, interval overlapping it',gap,B+5*D,3,now,'missing');
    is('3 gap inside the period',gap,B+4*D,2,now,'missing');
    for(const [name,t0,n] of [['weekly',B+2*D,7],['monthly',B-15*D,30],['custom',B+3*D,3]])is('8 '+name+' same interval',gap,t0,n,now,'missing');
    for(const [name,t0,n] of [['weekly',B+8*D,7],['custom',B+9*D,1]])is('8 '+name+' later period',gap,t0,n,now,'');
    is('9 across the month boundary',gap,Date.UTC(2026,0,31),2,now,'missing');
    check('9 period really crosses months',new Date(Date.UTC(2026,0,31)+D).getUTCMonth()===1);
    const all=run(gap,B,12,now);
    check('15/16 numbers independent of the period',near(clean.days[0].fuel,all.days[9].fuel)&&clean.days[0].fuel>0&&['acceptedTotal','allocatedTotal','unallocated','provisionalTotal','openProvisional'].every(k=>near(clean.fuelModel[k],all.fuelModel[k]))&&near(all.fuelModel.acceptedTotal,all.fuelModel.allocatedTotal+all.fuelModel.unallocated),JSON.stringify([clean.days[0].fuel,all.days[9].fuel]));
    const p1=drv(T0+8*H,20),open=rig([p1],[[T0-2*H,25]],[[T0-2*H,500],[p1.s+1000,499]]);
    is('4 provisional waiting for the next reading',open,T0,3,T0+2*D,'');
    const big=drv(T0+8*H,100),capped=rig([big],[[T0-2*H,25]],[[T0-2*H,500],...steps(big.s+1000,500,100)]);
    is('5 bound reached, sensors fine',capped,T0,3,T0+2*D,'awaiting');
    is('5 bound reached, period before the interval',capped,T0-10*D,7,T0+2*D,'');
    const refilled=rig([big],[[T0-2*H,25],[T0+D,40],[T0+D+H,39.5]],capped.fuelRange);
    is('5 bound at a refill that can no longer be settled',refilled,T0,2,T0+2*D,'missing');
    const un=rig([drv(T0+8*H,30)],[[T0-2*H,25],[T0+12*H,24]],[]);un.fuelRange=[[T0-2*H,500],[T0+5*D,500]];
    let m=run(un,T0,1,T0+6*D);check('6 unallocated inside the period',near(m.fuelModel.unallocatedInPeriod,1));
    m=is('7 unallocated outside the period',un,T0+2*D,3,T0+6*D,'');check('7 nothing unallocated shown',m.fuelModel.unallocatedInPeriod===0&&near(m.fuelModel.unallocated,1));
    const d1=drv(T0+8*H,10),lost=rig([d1],[[T0-2*H,25],[T0+12*H,24]],[[T0-2*H,500],[T0+8*H+3*60e3,'unavailable'],[T0+8*H+4*60e3,498],[T0+8*H+6*60e3,497]]);
    is('10 missing historical fuel range',lost,T0,1,T0+4*D,'missing');is('10 missing fuel range, later period',lost,T0+2*D,2,T0+4*D,'');
    const part=rig([d1],[[T0-2*H,25],[T0+12*H,24]],[[T0+8*H+60e3,500],[T0+8*H+120e3,499]]);
    is('11 partial interval coverage',part,T0,1,T0+4*D,'missing');is('11 partial coverage, later period',part,T0+2*D,2,T0+4*D,'');
    const back=rig([d1],[[T0-2*H,25],[T0+9*H,'unavailable'],[T0+5*D,25],[T0+6*D,24]],[[T0-2*H,500],...steps(d1.s+1000,500,10)]);
    m=is('12 outage, recovery and a settling drop',back,T0,7,T0+7*D,'');check('12 fully allocated',near(m.fuelModel.allocatedTotal,1)&&m.fuelModel.unallocated===0);
    const first=drv(T0+8*H,10),later=drv(T0+2*D+8*H,10),start=rig([first,later],[[T0-2*H,25],[T0+12*H,24],[T0+2*D+12*H,23]],[[T0-2*H,500],...steps(first.s+1000,500,10),...steps(later.s+1000,490,10)],{incompleteStart:true});
    is('history start inside the period',start,T0,1,T0+4*D,'missing');is('history start before the period',start,T0+2*D,2,T0+4*D,'');
    const bev=rig([d1],[],[]);m=is('13 BEV',bev,T0,1,T0+D,'');check('13 BEV has no fuel notes',!m.fuelModel.incomplete&&!m.fuelModel.awaiting&&!m.fuelUsed);
    const full=rig([d1],[[T0-2*H,25],[T0+12*H,24]],[[T0-2*H,500],...steps(d1.s+1000,500,10)]);
    is('14 PHEV with complete data',full,T0,3,T0+2*D,'');
    return fails;
  });
  assert.deepEqual(fuel214w,[],'2.1.4 fuel warning relevance: '+fuel214w.join('; '));
  console.log('PASS: 2.1.4 fuel warnings follow the shown period (gaps, bound, coverage, history start, BEV, invariant figures).');
  const fuel214r=await page.evaluate(()=>{
    const E=window.__DEEPAL_COMPANION_ENERGY,H=36e5,D=864e5,T0=Date.UTC(2026,0,1),C={fuel_tank_l:51,fuel_max:940,refuel_source:'volume'};
    const fails=[],check=(name,cond,detail)=>{if(!cond)fails.push(name+(detail!==undefined?' ('+JSON.stringify(detail)+')':''));};
    const near=(a,b,e=1e-9)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=e;
    const clone=o=>JSON.parse(JSON.stringify(o));
    const rig=(drives,volume,range,extra)=>{const pow=[],odo=[];let o=1000;for(const [s,min] of drives){pow.push([s,'on'],[s+min*60e3,'off']);odo.push([s,o],[s+min*60e3,o+min]);o+=min;}return Object.assign({batt:[[T0-2*H,50],[T0+60*D,45]],ac:[],dc:[],odo,pow,fuel:[],volume,fuelRange:range},extra||{});};
    const run=(raw,t0=T0,n=3,cfg=C)=>{const r=clone(raw);r.cfg=cfg;E.fuelLitres(r,cfg);return E.model(r,T0+20*D,18.4,t0,n,true,'UTC');};
    const km=m=>m.fuelModel.steps.reduce((a,x)=>a+x.km,0),iv=m=>m.fuelModel.intervals;
    const conserved=(name,m)=>{for(const x of iv(m))check(name+' conserves',near(Object.values(x.allocated).reduce((a,v)=>a+v,0)+x.unallocated,x.drop),x);check(name+' total',near(m.fuelModel.allocatedTotal+m.fuelModel.unallocated,m.fuelModel.acceptedTotal));};
    /* refuel inside one drive: 400 km -> 900 km while the volume rises 20 -> 45 L, then 1 L is used */
    const S=T0+8*H,M=60e3,drive=[[S,120]];
    const vol=[[T0-2*H,20],[S+20*M,45],[S+60*M,44],[S+90*M,43]];
    const rng=(jumpAt)=>[[T0-2*H,400],[S+5*M,398],[jumpAt,900],[S+40*M,890],[S+59*M,880],[S+80*M,870]].sort((a,b)=>a[0]-b[0]);
    for(const [name,at] of [['same report',S+20*M+1],['range first',S+17*M],['range after',S+24*M]]){
      const m=run(rig(drive,vol,rng(at)));conserved('refuel '+name,m);
      check('refuel during a drive, '+name,near(km(m),2+10+10+10),km(m));check('refuel, '+name+', nothing unallocated',m.fuelModel.unallocated===0,m.fuelModel.unallocated);}
    let m=run(rig(drive,vol,[[T0-2*H,400],[S+20*M+1,900],[S+21*M,940],[S+59*M,930],[S+80*M,920]]));
    check('a refuel that settles higher moves the baseline with it',near(km(m),20),km(m));
    m=run(rig(drive,[[T0-2*H,20],[S+60*M,19]],rng(S+20*M)));
    check('range recalculation without a refill keeps the baseline',near(km(m),2),km(m));check('no refill is invented',m.fuelModel.acceptedTotal===1);
    m=run(rig(drive,[[T0-2*H,20],[S+60*M,19]],[[T0-2*H,400],[S+10*M,398],[S+20*M,401],[S+30*M,397],[S+40*M,399],[S+50*M,396]]));
    check('small fluctuations still count net new lows only',near(km(m),4),km(m));
    m=run(rig(drive,vol,rng(S+45*M+1).filter(p=>p[0]!==S+40*M)));
    check('a jump far from the refill keeps the baseline',near(km(m),2),km(m));
    m=run(rig(drive,[[T0-2*H,20],[S+20*M,45]],rng(S+20*M+1)));
    check('an unconfirmed quantity rise is not yet a refill',near(km(m),2),km(m));
    /* late range reading: drop 24 L at S+60 min, range report `lag` ms later; the next interval must not see it again */
    const late=lag=>rig(drive,[[T0-2*H,25],[S+60*M,24],[S+100*M,23]],[[T0-2*H,500],[S+60*M+lag,490],[S+90*M,485]]);
    for(const lag of [0,1,5000]){m=run(late(lag));conserved('lag '+lag,m);
      check('late range within 5 s belongs to its drop, lag '+lag,iv(m)[0].rangeKm===10&&near(iv(m)[0].unallocated,0),iv(m)[0]);
      check('counted exactly once, lag '+lag,iv(m)[1].rangeKm===5&&m.fuelModel.openProvisional===0,[iv(m)[1].rangeKm,m.fuelModel.openProvisional]);}
    m=run(late(5001));check('later than 5 s stays with the next interval',iv(m)[0].unallocated===1&&iv(m)[1].rangeKm===15,iv(m).map(x=>x.rangeKm));
    m=run(rig(drive,[[T0-2*H,25],[S+60*M,24]],[[T0-2*H,500],[S+60*M+1,490]]));
    check('the late reading is no new provisional fuel',m.fuelModel.openProvisional===0&&near(m.fuelModel.allocatedTotal,1),m.fuelModel.openProvisional);
    m=run(rig(drive,[[T0-2*H,25],[S+60*M,24],[S+60*M+2000,23]],[[T0-2*H,500],[S+60*M+1,490],[S+60*M+2001,488]]));conserved('close drops',m);
    check('closely spaced drops each take their own reading',iv(m)[0].rangeKm===10&&iv(m)[1].rangeKm===2,iv(m).map(x=>x.rangeKm));
    m=run(rig(drive,[[T0-2*H,25],[S+60*M,24],[S+100*M,23]],[[T0-2*H,500],[S+60*M+1,490],[S+60*M+1,490],[S+90*M,485]]));
    check('duplicate observations count once',iv(m)[0].rangeKm===10&&iv(m)[1].rangeKm===5,iv(m).map(x=>x.rangeKm));
    /* source transition: level until the first litre reading, never crossed by the tolerance */
    const join=rig(drive,[[S+60*M+2000,24],[S+100*M,23]],[[T0-2*H,500],[S+60*M+3000,490],[S+90*M,485]],{fuel:[[T0-2*H,50],[S+60*M,48]]});
    m=run(join);conserved('source transition',m);
    check('a reading after the source change is not borrowed by the drop before it',iv(m)[0].rangeKm===0&&iv(m)[1].rangeKm===15,iv(m).map(x=>x.rangeKm));
    /* midnight: the late reading lands on the next day and the periods agree */
    const mid=T0+D,night=rig([[mid-30*M,60]],[[T0-2*H,25],[mid-1,24]],[[T0-2*H,500],[mid-10*M,495],[mid+1,490]]);
    const two=run(night,T0,2),week=run(night,T0-5*D,7),month=run(night,T0-28*D,30);conserved('midnight',two);
    check('midnight split follows the range readings',near(two.days[0].fuel,.5)&&near(two.days[1].fuel,.5),two.days.map(d=>d.fuel));
    check('weekly, monthly and custom agree',near(week.days[5].fuel,two.days[0].fuel)&&near(month.days[29].fuel,two.days[1].fuel)&&near(month.days[28].fuel,two.days[0].fuel),[week.days[5].fuel,month.days[28].fuel]);
    const bev=run(rig(drive,[],[]));check('BEV stays without fuel',!bev.fuelUsed&&!bev.fuelModel.intervals.length);
    return fails;
  });
  assert.deepEqual(fuel214r,[],'2.1.4 refuel baseline and late range reading: '+fuel214r.join('; '));
  console.log('PASS: 2.1.4 refuel range baseline and 5 s late range tolerance (refill correlation, fluctuations, transitions, midnight, conservation).');
  const fuel214ui=await page.evaluate(()=>{
    const E=window.__DEEPAL_COMPANION_ENERGY,UI=window.__DEEPAL_COMPANION_UI,H=36e5,D=864e5,T0=Date.UTC(2026,0,1),C={fuel_tank_l:51,fuel_max:940,refuel_source:'volume'};
    const fails=[],check=(name,cond,detail)=>{if(!cond)fails.push(name+(detail?' ('+detail+')':''));};
    const near=(a,b,e=1e-6)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=e;
    const clone=o=>JSON.parse(JSON.stringify(o));
    const drv=(s,km)=>({s,e:s+Math.max(1,km)*60e3,km});
    const rig=(drives,fuel,volume,range)=>{const pow=[],odo=[];let o=1000;for(const d of drives){pow.push([d.s,'on'],[d.e,'off']);odo.push([d.s,o],[d.e,o+d.km]);o+=d.km;}return {batt:[[T0-2*H,50],[T0+5*D,45]],ac:[],dc:[],odo,pow,fuel:fuel||[],volume:volume||[],fuelRange:range||[]};};
    const rr=(drops,start=500)=>{let v=start;const rows=[[T0-2*H,v]];for(const [t,k] of drops)for(let i=0;i<k;i++){v-=1;rows.push([t+i*1000,v]);}return rows;};
    const run=(raw,cfg=C,now=T0+3*D,t0=T0,nDays=4)=>{raw.cfg=cfg;E.fuelLitres(raw,cfg);return E.model(raw,now,18.4,t0,nDays,true,'UTC');};
    const fmtFor=nf=>UI.format({locale:{language:'en',number_format:nf,time_zone:'server'},config:{time_zone:'UTC',currency:'EUR'}});
    const fFor=fmt=>{const nl=fmt.numberLocale||'en';return (n,d)=>new Intl.NumberFormat(nl,{maximumFractionDigits:d,minimumFractionDigits:d}).format(n);};
    const render=(m,fmt,f,now,extra)=>{const host=document.createElement('div');host.innerHTML=E.perDayTable(m,Object.assign({lang:'en',fmt,now,hasFuel:true},extra||{}),f,()=>'d');return host;};
    const fmtDot=fmtFor('comma_decimal'),fmtComma=fmtFor('decimal_comma'),fDot=fFor(fmtDot),fComma=fFor(fmtComma);
    /* reconciled multi-day model with refuelling row and average */
    const d7=[drv(T0+8*H,4),drv(T0+D+8*H,6),drv(T0+2*D+8*H,10)],drop7=T0+2*D+12*H;
    const raw7=rig(d7,[],[[T0-2*H,25],[drop7,24]],rr([[d7[0].s+1000,4],[d7[1].s+1000,6],[d7[2].s+1000,10]]));
    const m=run(clone(raw7),C,drop7+H,T0,3),now=drop7+H;
    const rf={rows:[{t:T0+D+10*H,litres:10}],dayTotals:{'2026-01-02':{total:20,currency:'EUR'}},money:(v,c)=>'€'+Number(v).toFixed(2),average:{l_per_100km:5.5},fm:{litres:v=>fDot(v,1)+' L'}};
    const h=render(m,fmtDot,fDot,now,{refuels:rf}),txt=h.textContent;
    check('43 decimal point',txt.includes('Fuel consumed ≈ 0.2 L')&&!txt.includes('≈ 5.0 L/100 km'),txt.slice(0,500));
    check('15/41 refuel financial unchanged',txt.includes('Fuel added 10.0 L · Refuelling cost €20.00')&&!txt.includes('L/100 km')&&!txt.includes('NaN')&&!txt.includes('Infinity'));
    const hc=render(m,fmtComma,fComma,now,{refuels:{...rf,fm:{litres:v=>fComma(v,1)+' L'}}}),txtc=hc.textContent;
    check('43 decimal comma',txtc.includes('≈ 0,2 L'),txtc.slice(0,400));
    /* 60 km with 3 L: the period average, in the HA number format */
    const d3=drv(T0+8*H,60),m3=run(rig([d3],[],[[T0-2*H,25],[T0+12*H,22]],rr([[d3.s+1000,60]])),C,T0+13*H,T0,1),h3=render(m3,fmtComma,fComma,T0+13*H).textContent;
    check('period average',h3.includes('Fuel consumed ≈ 3,0 L')&&h3.includes('≈ 5,0 L/100 km (average)'),h3.slice(0,400));
    /* 44 small positive consumption is not 0 */
    const d5=drv(T0+8*H,20),raw5=rig([d5],[],[[T0-2*H,25]],rr([[d5.s+1000,1]]));
    const m5=run(clone(raw5),C,T0+12*H,T0,1),h5=render(m5,fmtDot,fDot,T0+12*H),txt5=h5.textContent;
    check('44 small positive',txt5.includes('≈ 0.05 L')&&!txt5.includes('L/100 km')&&!/≈ 0 L/.test(txt5),txt5.slice(0,400));
    /* unallocated and incomplete hints */
    const raw21=rig([drv(T0+8*H,30)],[],[[T0-2*H,25],[T0+12*H,24]],[]),m21=run(clone(raw21),C,T0+13*H,T0,1),txt21=render(m21,fmtDot,fDot,T0+13*H).textContent;
    check('unallocated hint',txt21.includes('Unallocated fuel: 1.0 L'),txt21.slice(0,300));
    const d36=drv(T0+8*H,100),m36=run(clone(rig([d36],[],[[T0-2*H,25]],rr([[d36.s+1000,100]]))),C,T0+12*H,T0,1),txt36=render(m36,fmtDot,fDot,T0+12*H).textContent;
    check('awaiting hint',txt36.includes('Some fuel estimates are awaiting updated fuel readings.')&&!txt36.includes('sensor data is missing'),txt36.slice(0,300));
    const d48=[0,4].map((n)=>drv(T0+n*D+8*H,4)),m48=run(rig(d48,[],[[T0-2*H,25],[T0+9*H,'unavailable']],rr(d48.map((x)=>[x.s+1000,4]))),C,T0+4*D+12*H,T0,5),txt48=render(m48,fmtDot,fDot,T0+4*D+12*H).textContent;
    check('incomplete hint',txt48.includes('Some fuel estimates are incomplete because sensor data is missing.')&&!txt48.includes('awaiting updated'),txt48.slice(0,300));
    /* 45 rendered text has no NaN, Infinity or negative numbers */
    const allText=txt+'|'+txtc+'|'+txt5+'|'+txt21+'|'+txt36+'|'+txt48;
    check('45 rendered finite',!/NaN|Infinity/.test(allText)&&!/\s-\d/.test(allText));
    /* info explanation through the existing info panel */
    let info='',infoMiles='',infoLegacy='';
    try{
      const ctx={lang:'en',cap:18.4,hasFuel:true,now,cur:false,st:{batt:{state:'50'}},fmt:fmtDot,chartWidth:360};
      info=E.view(m,ctx);infoMiles=E.view(m,{...ctx,cur:true,st:{batt:{state:'50'},range:{state:'229',attributes:{unit_of_measurement:'mi'}},fuelRange:{state:'400',attributes:{unit_of_measurement:'mi'}}}});
      const raw24=rig([drv(T0+8*H,10)],[],[[T0-2*H,25],[T0+8*H+5*60e3,24]],[]),m24=run(clone(raw24),C,T0+12*H,T0,1);
      infoLegacy=E.view(m24,{...ctx,now:T0+12*H});
    }catch(e){info='ERR:'+e.message;}
    check('info explanation',info.includes('Daily petrol consumption is estimated from vehicle range and fuel readings. Earlier estimates may be adjusted when updated fuel measurements arrive.'),info.slice(0,200));
    check('range in miles',/229<i>mi<\/i>/.test(infoMiles)&&/Fuel range 400 mi/.test(infoMiles),infoMiles.slice(0,600));
    check('legacy explanation',infoLegacy.includes('Petrol use: fuel drops recorded while driving.')&&!infoLegacy.includes('Daily petrol consumption is estimated from vehicle range'),infoLegacy.slice(0,200));
    return fails;
  });
  /* Today: estimates only with enough history, unknown is never 0, prices only for administrators */
  const today=await page.evaluate(()=>{
    const T=window.__DEEPAL_COMPANION_ENERGY.today,F=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}}),D=864e5,d0=Date.UTC(2026,5,1),out={};
    const days=(n,km)=>Array.from({length:n},(_,i)=>({t:d0+i*D,km:km(i)}));
    out.usual=T.usualKm({days:days(29,()=>30),firstReading:d0});out.rest=T.usualKm({days:days(29,i=>i%2?40:0),firstReading:d0});out.few=T.usualKm({days:days(29,()=>30),firstReading:d0+25*D});out.parked=T.usualKm({days:days(29,()=>0),firstReading:d0});
    const st=(o)=>({batt:{state:'60'},range:{state:'90'},fuel:{state:'50'},fuelRange:{state:'400'},ac:{state:'0'},dc:{state:'0'},pow:{state:'off'},...o});
    const x={fmt:F,lang:'en',now:d0+12*36e5,hasFuel:true,admin:true,symbol:'€',money:v=>'€'+v.toFixed(2),rate:v=>'€'+v+'/kWh',profiles:[{id:'home',name:'Home',price:.2},{id:'work',name:'Work',free:true},{id:'odd',name:'Odd',price:null}],st:st(),usual:30};
    out.live=T.live(x);const mi={unit_of_measurement:'mi'};out.miles=T.live({...x,usual:null,st:st({range:{state:'229',attributes:mi},fuelRange:{state:'400',attributes:mi}})});out.noUsual=T.live({...x,usual:null});out.ev=T.live({...x,hasFuel:false});out.unknown=T.live({...x,st:st({batt:{state:'unavailable'}})});out.charging=T.live({...x,left:'02:10',st:st({ac:{state:'16'}})});out.toTarget=T.live({...x,left:'02:10',target:{pct:80,text:'Target 80%'},end:{pct:80,minutes:65,at:Date.now()+65*6e4},st:st({ac:{state:'16'}})});
    const charge={kind:'charge',t:d0,row:{id:'c1',s:d0,kwh:8}},fuel={kind:'refuel',t:d0,row:{id:'r1',t:d0,litres:30}};
    out.prices=T.prices({...x,unpriced:[charge,fuel]});out.reader=T.prices({...x,admin:false,unpriced:[charge]});out.none=T.prices({...x,unpriced:[]});out.more=T.prices({...x,unpriced:[charge,charge,charge,charge,charge]});
    out.failed=T.cost({...x,expenses:null});out.waiting=T.cost(x);
    out.week=T.week({...x,days:days(7,i=>i*5).map((d,i)=>({...d,fuel:i===6?1:0}))});out.still=T.week({...x,days:days(7,()=>0)});return out;});
  assert.deepEqual([today.usual,today.rest,today.few,today.parked],[30,20,null,null],'usual distance: days without a drive count, too little history or driving gives none');
  assert.match(today.live,/≈ 3 days of your usual driving/);assert.match(today.live,/90<i>km<\/i>/);assert.match(today.miles,/229<i>mi<\/i>.*400<i>mi<\/i>/);assert(!/km/.test(today.miles),'a range sensor in miles is written in miles');
  assert(!/usual driving/.test(today.noUsual),'no estimate without history');assert(/Petrol/.test(today.live)&&!/Petrol|Fuel range/.test(today.ev),'an electric car sees no petrol');
  assert(/–/.test(today.unknown)&&!/>0%/.test(today.unknown),'an unknown battery is never 0');assert(/2h 10′ left/.test(today.charging)&&/Full at/.test(today.charging),'charging: finish time first');assert(/80% at ~/.test(today.toTarget)&&/1h 5′ left/.test(today.toTarget)&&!/Full at|Target 80%/.test(today.toTarget),'with a target ahead the end is the target, said once');
  assert.equal((today.prices.match(/data-td-assign/g)||[]).length,2,'own profiles with a known price or free, for charges only');assert.equal((today.prices.match(/data-td-price/g)||[]).length,2);
  assert(/Charging/.test(today.reader)&&!/<button/.test(today.reader),'a user who cannot change prices gets no buttons');assert.equal(today.none,'');assert.match(today.more,/Show 2 more in Costs/);
  assert(/could not be loaded/.test(today.failed)&&/aria-busy/.test(today.waiting)&&!/0\.00/.test(today.failed+today.waiting),'loading or failed costs are never 0');
  assert(/105 <i>km/.test(today.week)&&(today.week.match(/class="on"/g)||[]).length===2&&/No drives/.test(today.still),'seven days: total, one petrol mark and its key');
  assert.deepEqual(fuel214ui,[],'2.1.4 fuel UI/localization: '+fuel214ui.join('; '));
  console.log('PASS: 2.1.4 fuel UI (approximation marker, small values, unallocated/incomplete hints, HA point/comma, info explanation).');
};
