/* Card-level Notifications component: the bell badge in the card header, the unread count for this Home Assistant user
   (kept by the backend, so it follows the user across devices), the one-a-minute refresh while the page is visible and the
   mark-seen call. The notification list, rules and panel stay in their own served modules; the card opens the popup and
   passes explicit dependencies (_notificationPart in card.js). */
function CompanionNotificationCard(deps){this.d=deps;this.unread=0;this.timer=0;this.busy=false;}
CompanionNotificationCard.prototype.paint=function(){
  const button=this.d.el()?.nfbell;if(!button)return;
  button.hidden=(this.d.config().top_buttons_hidden||[]).includes('bell');
  const n=button.hidden||this.d.preview()?0:this.unread||0,key=String(n);
  if(button._drawn!==key){button._drawn=key;button.innerHTML=ico('chat')+(n?`<i class="bdg">${n>9?'9+':n}</i>`:'');button.title=T('Notifications')+(n?` · ${n}`:'');button.setAttribute('aria-label',button.title);}
  /* only a connected card refreshes: a reply that lands after disconnect must not restart the timer on a removed card */
  if(!button.hidden&&!this.timer&&this.d.connected()){this.check();this.timer=setInterval(()=>this.check(),60000);}
};
/* One small request a minute while the page is visible; never in the settings preview, never while the list is open. */
CompanionNotificationCard.prototype.check=async function(mark){
  if(this.d.preview())return;
  const h=this.d.hass();if((!mark&&(document.hidden||this.d.sheetOpen()))||!h||!h.companionRequest||(h.user&&h.user.is_admin===false)||this.busy)return;
  this.busy=true;
  try{
    const r=await h.companionRequest("notifications_unread",mark?{mark:true}:{}),n=Number(r&&r.unread)||0;
    if(n!==this.unread){this.unread=n;this.paint();}
  }catch(e){/* the badge is optional */}finally{this.busy=false;}
};
CompanionNotificationCard.prototype.markSeen=function(){
  if(this.d.preview())return;
  if(this.unread){this.unread=0;this.paint();}
  this.busy=false;this.check(true);
};
CompanionNotificationCard.prototype.destroy=function(){clearInterval(this.timer);this.timer=0;};
