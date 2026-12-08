/* The archive, rather than a raw battery jump, owns charging assignment prompts. Charge Assignment Prompt component: owns its
   strip, its interactions and the request in flight. The prompt record is backend data held by the bridge (card._compChargePrompt);
   the card passes explicit dependencies (_chargePromptPart in card.js). */
function CompanionChargePrompt(deps){this.d=deps;this.busy=false;}
registerCardComponent({id:"charge-prompt",update:card=>card._chargePromptPart().render()});
CompanionChargePrompt.prototype.render=function(){
  if(!this.d.el()?.card)return;
  let node=this.d.el().card.querySelector('.charge-assignment-prompt');
  const prompt=this.d.prompt();
  const preview=this.d.preview(),demo=preview&&this.d.previewMode()==='charge-detected';
  if((preview&&!demo)||!prompt||this.d.config().hidden.includes('reminder')){node?.remove();return;}
  if(!node){
    node=document.createElement('section');node.className='charge-assignment-prompt';
    node.addEventListener('change',()=>{const button=node.querySelector('[data-charge-prompt=assign]');if(button)button.disabled=!node.querySelector('select').value;});
    node.addEventListener('click',async event=>{
      const button=event.target.closest('[data-charge-prompt]');if(!button)return;
      const action=button.dataset.chargePrompt,record=this.d.prompt(),generation=this.d.generation();if(!record||this.busy)return;
      if(this.d.preview()){
        if(this.d.previewMode()!=='charge-detected')return;
        if(action==='costs'){this.d.toast('Demo: open Sessions to enter a charging cost. No data was changed.','ok');return;}
        if(action==='assign'&&!node.querySelector('select').value)return;
        this.d.previewDone();this.d.clearPrompt();this.render();
        this.d.toast(action==='assign'?'Demo: profile assigned. No costs were saved.':'Demo: reminder dismissed. Change the preview state to test again.','ok');return;
      }
      if(action==='costs'){this.d.openCosts();return;}
      node.querySelectorAll('button').forEach(item=>item.disabled=true);this.busy=true;
      try{
        if(action==='assign'){
          const profile=node.querySelector('select').value;if(!profile)throw Error(T('Choose a charging profile.'));
          await companionRequest(this.d.rawHass(),this.d.owner(),'charge_profile_assign',{session_id:record.id,profile_id:profile});
        }else if(action==='dismiss')await companionRequest(this.d.rawHass(),this.d.owner(),'charge_prompt_dismiss',{session_id:record.id});
        this.busy=false;if(generation!==this.d.generation())return;this.d.clearPrompt();this.render();await this.d.reload();
      }catch(error){this.busy=false;if(generation!==this.d.generation())return;node.querySelectorAll('button').forEach(item=>item.disabled=false);this.d.toast(tError(error.message||String(error)),'error');await this.d.reload();}
    });
    if(this.d.el().costs)this.d.el().costs.before(node);else this.d.el().hero.parentNode.append(node); /* the Settings gear lives inside the image, so it is no longer a place to insert next to */
  }
  node.style.order=String(this.d.config().order.indexOf('reminder'));
  const signature=JSON.stringify(prompt);if(node.dataset.signature===signature)return;node.dataset.signature=signature;
  const admin=this.d.rawHass()?.user?.is_admin,selected=node.querySelector('select')?.value||(admin?prompt.profiles.find(profile=>profile.default)?.id:'')||'';
  node.innerHTML='<div class="charge-prompt-title">'+ico('plug')+'<b>'+esc(T('Charging detected'))+'</b><span>+'+esc(new Intl.NumberFormat(this.d.hass()?.locale?.language||'en',{maximumFractionDigits:0}).format(prompt.gain))+'%</span></div><p>'+esc(T('Assign a charging profile or enter the cost.'))+'</p>'+(admin?'<div class="charge-prompt-profile"><select aria-label="'+esc(T('Charging profile'))+'"><option value="">'+esc(T('Choose a charging profile'))+'</option>'+prompt.profiles.map(profile=>'<option value="'+esc(profile.id)+'">'+esc(profile.name||profile.id)+(profile.free?' · '+esc(T('Free')):profile.price!=null?' · '+esc(String(profile.price))+' '+esc(currencySymbol(this.d.hass()?.config?.currency,this.d.hass()?.locale?.language||'en'))+'/kWh':'')+'</option>').join('')+'</select><button data-charge-prompt="assign" disabled>'+esc(T('Assign'))+'</button></div>':'')+'<div class="charge-prompt-actions"><button data-charge-prompt="costs">'+esc(T('Charging costs'))+' ›</button><button data-charge-prompt="dismiss">'+esc(T('Dismiss until next charge'))+'</button></div>';
  if(admin){const select=node.querySelector('select');select.value=selected;node.querySelector('[data-charge-prompt=assign]').disabled=!select.value;window.__DEEPAL_COMPANION_UI.enhanceChoices(node,this.d.hass());}
};
