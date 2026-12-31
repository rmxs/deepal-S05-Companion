import "/deepal_companion/frontend/companion-card.js?v=2.3.0&rev=20261231-36";

const TAG = "deepal-companion-card";
const selectionKey = hass => "deepal-companion-selection:" + String(hass?.user?.id || "local");
const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));

/* Where the reader was. Home Assistant takes a page off the screen while the app is in the background and shows it again from the top, or makes a
   new one. Only a page that left while its address stayed the same goes back to its place; opened again from the menu it starts at the top. */
let left = 0;

// A page that shows only the Companion card: no profile dropdown, no toolbar, no settings.
// It uses the profile and design fixed for this page in Card Settings → Vehicle, otherwise the profile last chosen in Card Settings (kept in this browser), otherwise the first one.
class DeepalCompanionCardPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({mode: "open"});
    const style = document.createElement("style");
    style.textContent = ":host{display:block;box-sizing:border-box;background:var(--primary-background-color);color:var(--primary-text-color)}"
      + ".page{box-sizing:border-box;width:100%;max-width:960px;margin:0 auto;padding:12px 12px calc(12px + env(safe-area-inset-bottom))}"
      + "@media(max-width:699px){.page{min-height:var(--card-page-h,100dvh);padding:0}}"
      + ".note{padding:32px 16px;text-align:center;color:var(--secondary-text-color)}"
      + TAG + "{display:block;width:100%}";
    this.page = document.createElement("div");
    this.page.className = "page";
    this.shadowRoot.append(style, this.page);
  }
  set hass(hass) {
    this._hass = hass;
    if (this.card) this.card.hass = hass;
    if (!this.started) { this.started = true; this.start(); }
  }
  // Home Assistant also passes narrow, route and panel; the card does not need them.
  set narrow(_) {}
  set route(_) {}
  set panel(_) {}
  /* The page height is what is left below Home Assistant's own top area (status bar, header), so the card never ends below the screen.
     Measured once per width and only from the page's place in the document: while scrolling, the on-screen position is negative and the
     page would grow, and a phone's address bar changes the visible height every few seconds as it slides. Either one resized the page
     under the finger, which pulled it back up mid-scroll. Nothing here follows a scroll any more. */
  fit = () => { const w = window.innerWidth, h = Math.round(window.visualViewport?.height || window.innerHeight); const bar = w < 700 ? Math.round(h * 0.04) : 0; /* phones: leave room for the bottom bar / gesture area */
    if (h <= 0 || w >= 700) { this.style.removeProperty("--card-page-h"); this._fitW = w; return; }
    if (w === this._fitW && this._fitH && this.getBoundingClientRect().top < -1) return; /* scrolled: a height change here moves the page */
    const top = Math.max(0, Math.round(this.getBoundingClientRect().top + (window.scrollY || 0))); /* document position, the same at any scroll */
    this._fitW = w; this._fitH = h;
    this.style.setProperty("--card-page-h", Math.max(320, h - top - bar) + "px"); };
  note = () => { this.top = document.scrollingElement?.scrollTop || 0; };
  /* Waits until the page is long enough again (a new card loads first). The reader's own touch ends it. */
  back() {
    const to = left, until = Date.now() + 5000, page = document.scrollingElement; left = 0; if (!to || !page) return;
    let stop = false; const end = () => { stop = true; for (const by of ["touchstart", "wheel", "keydown"]) window.removeEventListener(by, end); };
    for (const by of ["touchstart", "wheel", "keydown"]) window.addEventListener(by, end, { passive: true });
    const look = () => { if (stop || this.gone) return end(); if (page.scrollHeight - page.clientHeight >= to - 2) { page.scrollTop = to; return end(); } if (Date.now() < until) requestAnimationFrame(look); else end(); };
    requestAnimationFrame(look);
  }
  disconnectedCallback() { this.gone = true; left = location.pathname === this.at ? this.top || 0 : 0; window.removeEventListener("scroll", this.note); window.removeEventListener("resize", this.fit); window.removeEventListener("orientationchange", this.fit); window.visualViewport?.removeEventListener("resize", this.fit); }
  connectedCallback() { this.gone = false; this.at = location.pathname; this.top = 0; window.addEventListener("scroll", this.note, { passive: true }); this.back(); this.fit(); requestAnimationFrame(this.fit); window.addEventListener("resize", this.fit); window.addEventListener("orientationchange", this.fit); window.visualViewport?.addEventListener("resize", this.fit); }
  async start() {
    try {
      const rows = await this._hass.callWS({type: "deepal_companion/request", op: "list"});
      if (this.gone) return;
      const choices = rows.flatMap(car => car.views.map(view => ({vehicle_id: car.id, view_id: view.id})));
      if (!choices.length) { this.page.innerHTML = '<p class="note">No Deepal vehicle is set up yet.</p>'; return; }
      // A profile and design fixed by an administrator for this page win over this browser's last choice.
      let pin = {};
      try { pin = await this._hass.callWS({type: "deepal_companion/card_panel"}) || {}; } catch (_) {}
      if (this.gone) return;
      let saved = {};
      try { saved = JSON.parse(localStorage.getItem(selectionKey(this._hass)) || "null") || {}; } catch (_) {}
      const pinned = pin.view_id ? choices.find(c => c.vehicle_id === pin.vehicle_id && c.view_id === pin.view_id) : null;
      const choice = pinned || choices.find(c => c.vehicle_id === saved.vehicle_id && c.view_id === saved.view_id) || choices[0];
      this.show(choice, pin.design || "");
    } catch (error) {
      if (!this.gone) this.page.innerHTML = '<p class="note" role="alert">' + escape(window.__DEEPAL_COMPANION_UI?.tError?.(error?.message) || "Deepal Companion could not be loaded.") + "</p>";
    }
  }
  show(choice, design = "") {
    this.card?.remove();
    const card = document.createElement(TAG);
    card.setConfig({type: "custom:" + TAG, vehicle_id: choice.vehicle_id, view_id: choice.view_id});
    card.setAttribute("data-app", ""); card._pageDesign = design; /* the card reads this when it picks its layout; it is never saved to the profile */
    card.hass = this._hass;
    this.card = card;
    this.page.append(card);
  }
}
if (!customElements.get("deepal-companion-card-panel")) customElements.define("deepal-companion-card-panel", DeepalCompanionCardPanel);
