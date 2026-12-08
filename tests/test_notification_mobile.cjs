const assert=require('assert');
/* Alert Center on a phone: a rule that lists warning sources shows its selected choices with readable colours (the pressed
   chip text differs from its own background), and opening a rule from a scrolled list lands at the editor header. Mocked only. */
module.exports=async page=>{
 const nav=require('./cc_nav.cjs'),added=[];
 await nav.deep(page);
 const view=v=>page.waitForFunction(v=>!!window.__dq('.ac [data-ac-view="'+v+'"]')&&!window.__dq('.ac [aria-busy="true"]'),v,{timeout:15000});
 try{
  await page.setViewportSize({width:390,height:800});
  /* make sure the warning sources of the diagnostic rule exist as entities (severity 'r' choices) */
  added.push(...await page.evaluate(()=>{const p=document.querySelector('deepal-companion-panel'),K=window.__DEEPAL_COMPANION_UI.notificationContext,out=[];for(const [key,,,severity] of K.DIAG){if(severity!=='r')continue;const id=K.resolveId(window.testHass,p.config,key);if(!window.testHass.states[id]){window.testHass.states[id]={state:'off',attributes:{},last_changed:new Date().toISOString()};out.push(id);}}return out;}));
  await nav.open(page,'alerts');await view('overview');
  await page.evaluate(()=>window.__dq('[data-ac-tab="rules"]').click());await view('rules');
  await page.evaluate(()=>{const b=window.__dq('.sh-body');b.scrollTop=b.scrollHeight;});
  await page.evaluate(()=>window.__dq('[data-ac-rule="warn_crit"]').click());await view('rule');
  const open=await page.evaluate(()=>{const b=window.__dq('.sh-body'),h=window.__dq('.sh h2');return {top:b.scrollTop,head:h?h.getBoundingClientRect().top:null};});
  assert.ok(open.top<=2&&open.head!==null&&open.head<240,'A phone rule editor opens at its header '+JSON.stringify(open));
  const chips=await page.evaluate(()=>{const num=c=>c.match(/[\d.]+/g).map(Number),f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4);},lum=([r,g,b])=>.2126*f(r)+.7152*f(g)+.0722*f(b);
   const base=el=>{for(let n=el;n;n=n.parentElement||n.getRootNode()?.host){const c=num(getComputedStyle(n).backgroundColor);if(c.length>=3&&(c[3]===undefined||c[3]>=.99))return c.slice(0,3);}return [24,24,28];};
   const on=[...window.__dqa('.ac-chips button[aria-pressed="true"]')];return on.map(b=>{const s=getComputedStyle(b),bg=num(s.backgroundColor),fg=num(s.color),a=bg[3]===undefined?1:bg[3],under=base(b.parentElement),mix=[0,1,2].map(i=>bg[i]*a+under[i]*(1-a)),l1=lum(fg),l2=lum(mix);return {fg:s.color,bg:s.backgroundColor,ratio:(Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05)};});});
  assert.ok(chips.length>=3,'the rule shows its selected warning choices: '+chips.length);
  assert.ok(chips.every(c=>c.fg!==c.bg&&c.ratio>=3),'Selected choices are readable: '+JSON.stringify(chips.filter(c=>c.ratio<3)));
 }finally{await page.evaluate(ids=>{for(const id of ids)delete window.testHass.states[id];},added);await nav.close(page).catch(()=>{});await page.setViewportSize({width:1440,height:1050});}
 console.log('PASS: selected warning choices are readable and a phone rule editor opens at its header.');
};
