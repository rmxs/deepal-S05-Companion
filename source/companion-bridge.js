/* New persistence boundary: profiles live in Companion SQLite; dashboard YAML is identifiers only. */
/* Home Assistant can reject a request with a plain object or a code instead of an Error, for example when the
   connection drops while the app is in the background. Callers always get an Error with readable text. */
const readableError = error => {
  if (error instanceof Error && typeof error.message === "string" && error.message) return error;
  const source = error && typeof error === "object" ? error : {};
  const inner = [source.error, source.body].find(value => value && typeof value === "object") || {};
  const code = typeof error === "number" ? error : source.code ?? inner.code;
  const text = [source.message, inner.message, source.error, error].find(value => typeof value === "string" && value.trim());
  const lost = code === 3 || /connection.?lost/i.test(String(code));
  const result = new Error(text || (lost ? "Connection to Home Assistant was lost. Try again." : "Home Assistant did not answer. Try again."));
  if (code !== undefined) result.code = code;
  return result;
};
const companionRequest = (hass, owner, op, data = {}) => hass.callWS({
  type: "deepal_companion/request", op,
  vehicle_id: owner.vehicle_id, view_id: owner.view_id, data
}).catch(error => { throw readableError(error); });
/* One entity's history from the Home Assistant recorder and the Companion archive, without duplicates (F-03).
   The archive stamps a reading when Companion receives the state change, 0.1-0.4 ms after the recorder's own time
   (measured: 38 readings, 0-393 µs), and a charge's curve import also stores the recorder's copy, so one reading can
   arrive three times. An archive row is the same reading when the recorder has the same entity with the same state
   within COMPANION_HISTORY_MATCH_S; the recorder row is kept (it is complete and authoritative) and the archive row
   dropped. Two equal archive rows that close together are one reading saved twice. Everything else is kept: archive-only
   and recorder-only readings, zeros, "unavailable" and damaged-hour markers, gaps (nothing is interpolated). 50 ms is
   over 100 times the largest measured offset and far below the spacing of two real readings of one entity with the same
   value (Home Assistant only records a change; the archive heartbeat is minutes apart). Recorder rows are never removed. */
const COMPANION_HISTORY_MATCH_S = 0.05;
function companionMergeHistory(nativeRows, archiveRows, stamp, tolerance = COMPANION_HISTORY_MATCH_S) {
  const valid = rows => (Array.isArray(rows) ? rows : []).filter(row => row && Number.isFinite(stamp(row))).sort((a, b) => stamp(a) - stamp(b));
  const recorder = valid(nativeRows), archive = valid(archiveRows);
  /* The same number can be written differently: the archive's compressed hours return "6" where the recorder has "6.0".
     Numbers are compared as numbers; any other state (unavailable, on, off) as text. Two different values never match. */
  const value = row => {
    const raw = row.s !== undefined ? row.s : row.state;
    const text = String(raw), number = typeof raw === "number" ? raw : text.trim() === "" ? NaN : Number(text);
    return Number.isFinite(number) ? "#" + number : text;
  };
  const times = new Map();
  for (const row of recorder) { const key = value(row); if (!times.has(key)) times.set(key, []); times.get(key).push(stamp(row)); }
  const recorded = (list, t) => {
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid] < t - tolerance) lo = mid + 1; else hi = mid; }
    return lo < list.length && list[lo] <= t + tolerance;
  };
  const kept = [];
  let last = null;
  for (const row of archive) {
    const t = stamp(row), key = value(row);
    if (recorded(times.get(key) || [], t)) continue;
    if (last && value(last) === key && t - stamp(last) <= tolerance) continue;
    kept.push(row);
    last = row;
  }
  return [...recorder, ...kept].sort((a, b) => stamp(a) - stamp(b));
}
/* The recorder keeps a state without its unit. The archive knows when a distance was saved in another unit than the one it has now
   (database.py "_unit_spans": [before, first, last, after, factor]), so those recorder rows are converted like the archive's own.
   Between the last reading in one unit and the first in the other nobody can tell which it was: such a row is left out. */
function companionConvertUnits(rows, spans, stamp, tolerance = COMPANION_HISTORY_MATCH_S) {
  if (!Array.isArray(rows) || !Array.isArray(spans) || !spans.length) return rows;
  const out = [];
  for (const row of rows) {
    const t = stamp(row), span = spans.find(([before, , , after]) => (before === null || t > before + tolerance) && (after === null || t < after - tolerance));
    if (!span) { out.push(row); continue; }
    const [before, first, last, , factor] = span, raw = row.s !== undefined ? row.s : row.state, value = String(raw).trim() === "" ? NaN : Number(raw);
    if (!Number.isFinite(value)) { out.push(row); continue; } /* "unavailable" has no unit */
    if ((before !== null && t < first - tolerance) || t > last + tolerance) continue;
    out.push({ ...row, [row.s !== undefined ? "s" : "state"]: String(Math.round(value * factor * 1000) / 1000) });
  }
  return out;
}
window.__DEEPAL_COMPANION_HISTORY = Object.freeze({ merge: companionMergeHistory, convert: companionConvertUnits, MATCH_S: COMPANION_HISTORY_MATCH_S });
function companionFacade(hass, card) {
  return new Proxy(hass, {
    get(target, key) {
      if (key === "companionRequest") return (op, data) => companionRequest(target, card._companion, op, data);
      if (key === "companionRecorderHistory") return message => target.callWS(message);
      if (key === "callWS") return async (message) => {
        const owner = card._companion;
        if (message.key?.startsWith("deepal_charge_costs_")) {
          const key=JSON.stringify(owner),bases=card._compCostsBases??=new Map();
          const remember=value=>{bases.delete(key);bases.set(key,structuredClone(value));while(bases.size>4)bases.delete(bases.keys().next().value);};
          if(message.type === "frontend/get_user_data"){
            const response=await companionRequest(target, owner, "costs_get");
            remember(response.value);return response;
          }
          if(message.type === "frontend/set_user_data"){
            const previous=bases.get(key);
            if(!previous)throw Error('Reload charging settings before saving.');
            const changes={},expected={};
            if(JSON.stringify(previous.profiles)!==JSON.stringify(message.value.profiles)){
              changes.profiles=message.value.profiles;expected.profiles=previous.profiles;
            }
            const receipts=Object.entries(message.value.sessions||{}).filter(([id,value])=>JSON.stringify(value)!==JSON.stringify(previous.sessions?.[id]));
            if(receipts.length){changes.sessions=Object.fromEntries(receipts);expected.sessions=Object.fromEntries(receipts.map(([id])=>[id,previous.sessions?.[id]??null]));}
            if(!Object.keys(changes).length)return {};
            const response=await companionRequest(target,owner,"costs_set",{changes,expected_changes:expected});
            remember(message.value);return response;
          }
        }
        if (message.type === "history/history_during_period") {
          const [native, archive] = await Promise.allSettled([
            target.callWS(message),
            companionRequest(target, owner, "history", { entity_ids: message.entity_ids, start_time: message.start_time, end_time: message.end_time })
          ]);
          if (native.status === "rejected" && archive.status === "rejected") throw archive.reason;
          const combined = {};
          const stamp = r => typeof (r.lu ?? r.lc) === "number" ? (r.lu ?? r.lc) : Date.parse(r.last_updated || r.last_changed) / 1000;
          for (const id of message.entity_ids || []) {
            const spans = archive.status === "fulfilled" ? archive.value?._unit_spans?.[id] : undefined, own = native.status === "fulfilled" ? native.value?.[id] : [];
            combined[id] = companionMergeHistory(companionConvertUnits(own, spans, stamp),
              archive.status === "fulfilled" ? archive.value?.[id] : [], stamp);
          }
          if (archive.status === "fulfilled" && archive.value?._damaged) combined._companion_damaged = true; /* saved hours that could not be read */
          return combined;
        }
        return target.callWS(message);
      };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
}
const companionOriginalHass = Object.getOwnPropertyDescriptor(DeepalS05Card.prototype, "hass").set;
const companionOriginalConnected = DeepalS05Card.prototype.connectedCallback;
const companionOriginalDisconnected = DeepalS05Card.prototype.disconnectedCallback;
function companionQueueWrite(card,hass,owner,data){
  const queues=card._compWriteQueues||(card._compWriteQueues=new Map()),key=JSON.stringify(owner);
  const revisions=card._compRevisions||(card._compRevisions=new Map());
  // The revision is read when the write runs, so queued saves chain on the previous save's result.
  const request=(queues.get(key)||Promise.resolve()).catch(()=>{}).then(async()=>{
    const response=await companionRequest(hass,owner,"config_patch",{...data,expected_revision:revisions.get(key)});
    revisions.set(key,response.revision);return response;
  });
  queues.set(key,request);
  const clear=()=>{if(queues.get(key)===request)queues.delete(key);};request.then(clear,clear);
  return request;
}
DeepalS05Card.getStubConfig = () => ({ type: "custom:deepal-companion-card" });
DeepalS05Card.prototype.setConfig = function(config) {
  const previous=this._companion;
  if(previous&&previous.vehicle_id===config.vehicle_id&&previous.view_id===config.view_id){this._compInput=config;return;}
  if(previous?.vehicle_id&&this._compDirty&&this._rawHass){
    companionQueueWrite(this,this._rawHass,{...previous},{patch:{...this._local}})
      .catch(error=>{this._compPreviousSaveError=tError(error.message||String(error));if(this._c)this._toast(this._compPreviousSaveError,"error");});
  }
  clearTimeout(this._compTimer);
  this._compUnsubscribe?.();this._compUnsubscribe=null;
  this._compGeneration=(this._compGeneration||0)+1;
  this._compChargePrompt=null;this.shadowRoot.querySelector('.charge-assignment-prompt')?.remove();
  this._compRefuelPrompt=null;this.shadowRoot.querySelector('.fuel-strip')?.remove();
  this._compFetching=false;this._compAgain=false;this._compSaving=false;this._compDirty=false;
  this._local={};this._remoteErr=false;this._compLastLoaded=false;this._hview=null;
  this._companion = { vehicle_id: config.vehicle_id, view_id: config.view_id };
  this._compInput = config;
  this._compConfigSignature = null;
  this._remoteLoaded = false;
  this._c = null;
  if (this._rawHass) this._loadRemote();
};
Object.defineProperty(DeepalS05Card.prototype, "hass", {
  set(hass) {
    this._rawHass = hass;
    companionOriginalHass.call(this, companionFacade(hass, this));
    if (this._companion && !this._compConfigSignature) this._loadRemote();
  }
});
/* What makes the card build itself again. Of the capability answer only the two values the card uses count: a fuel sensor that drops
   out or returns changes the rest of it, and rebuilding the card then closed the open window and the editor in it. */
const companionConfigSignature = (response) => {
  const cap = response.config?.capability;
  return JSON.stringify({...response, config:{...response.config, capability:cap && [cap.has_fuel, cap.auto_capacity_kwh]}, charge_prompt:undefined, refuel_prompt:undefined, maintenance:undefined});
};
DeepalS05Card.prototype._loadRemote = async function() {
  if (!this._rawHass || this._compFetching) { this._compAgain = true; return; }
  this._compFetching = true;
  const generation=this._compGeneration,owner={...this._companion};
  try {
    if (!owner.vehicle_id) {
      const list = await this._rawHass.callWS({type:"deepal_companion/request",op:"list"});
      if (!list.length) throw new Error(T("Add a vehicle in Deepal Companion first."));
      if(generation!==this._compGeneration)return;
      owner.vehicle_id = list[0].id;
    }
    const response = await companionRequest(this._rawHass, owner, "config_get");
    if(generation!==this._compGeneration)return;
    this._companion={vehicle_id:owner.vehicle_id,view_id:response.view_id};
    this._compViewName=response.view_name;
    this._compChargePrompt=response.charge_prompt||null;this._renderChargePrompt?.();
    this._compRefuelPrompt=response.refuel_prompt||null;this._renderRefuelPrompt?.();
    const maintenance=response.maintenance||null,maintenanceChanged=JSON.stringify(maintenance)!==JSON.stringify(this._compMaintenance||null);
    this._compMaintenance=maintenance;if(maintenanceChanged&&this._c)this._force();
    const signature = companionConfigSignature(response);
    // Local unsaved edits are never replaced by a subscription response.
    if (!this._compSaving && !this._compDirty && signature !== this._compConfigSignature) {
      this._compConfigSignature = signature;
      (this._compRevisions||(this._compRevisions=new Map())).set(JSON.stringify(this._companion),response.revision);
      this._yaml = { ...response.config, type:"custom:deepal-companion-card", ...this._companion };
      this._local = {};
      this._c = mergeConfig(this._yaml, {});
      if(!this._compLastLoaded){this._compLastLoaded=true;this._last=lsRead("deepal-s05-last:"+this._c.prefix)||this._last||{};}
      this._built = false; this._sig = null; this._remoteLoaded = true;
      this._cvReset(); this._force();
      if(this._compPreviousSaveError){this._toast(this._compPreviousSaveError,"error");this._compPreviousSaveError=null;}
    }
    if (!this._compUnsubscribe && this.isConnected) {
      const unsubscribe = await this._rawHass.connection.subscribeMessage(
        message => {
          if (message.vehicle_id !== this._companion.vehicle_id) return;
          /* A recording signal that changes nothing a card shows carries the same revision: skip the request (settings, costs and finished charges raise it). */
          if (message.revision !== undefined && message.revision === this._compSeenRevision) return;
          this._compSeenRevision = message.revision; this._loadRemote();
        },
        {type:"deepal_companion/subscribe"}
      );
      if(this.isConnected&&generation===this._compGeneration)this._compUnsubscribe=unsubscribe;else unsubscribe();
    }
  } catch (error) {
    if(generation!==this._compGeneration)return;
    this._compSeenRevision = undefined; /* a failed load must not hide the next signal */
    if (!this._c) {
      console.error("Deepal Companion could not load", error);
      const tr = (key) => window.__DEEPAL_COMPANION_UI?.t?.(key) ?? key, esc = (text) => String(text).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
      this.shadowRoot.innerHTML = '<ha-card style="padding:18px"><p style="margin:0 0 12px">' + esc(tr("Deepal Companion couldn’t load. Check that Home Assistant is reachable and try again.")) + '</p><button class="companion-retry" style="padding:8px 14px;cursor:pointer">' + esc(tr("Try again")) + '</button></ha-card>';
      this.shadowRoot.querySelector(".companion-retry")?.addEventListener("click", () => this._loadRemote());
    }
    else this._toast(tError(readableError(error).message), "error");
  } finally {
    if(generation===this._compGeneration){this._compFetching = false;
    if (this._compAgain) { this._compAgain = false; queueMicrotask(()=>this._loadRemote()); }}
  }
};
DeepalS05Card.prototype._lsKey = function() { return "deepal-companion-view:" + this._companion?.view_id; };
DeepalS05Card.prototype._saveYaml = function() {
  this._compDirty = true;
  clearTimeout(this._compTimer);
  this._compTimer = setTimeout(()=>this._doSaveYaml(), 300);
};
DeepalS05Card.prototype._doSaveYaml = async function() {
  if (this._compSaving || !this._rawHass || !this._compDirty) return;
  const patch = { ...this._local };
  const generation=this._compGeneration,owner={...this._companion};
  this._compSaving = true;
  try {
    const response = await companionQueueWrite(this,this._rawHass,owner,{patch});
    if(generation!==this._compGeneration)return;
    // Remove only settings that still equal the saved snapshot.
    for (const key of Object.keys(patch)) if (JSON.stringify(this._local[key]) === JSON.stringify(patch[key])) delete this._local[key];
    this._compDirty = Object.keys(this._local).length > 0;
    this._yaml = {...response.config,type:"custom:deepal-companion-card",...this._companion};
    this._c = mergeConfig(this._yaml, this._local);
    this._compConfigSignature = companionConfigSignature(response);
    this._remoteErr = false;
  } catch (error) {
    if(generation!==this._compGeneration)return;
    if(/changed elsewhere/i.test(error.message||"")){
      // Another editor saved first: drop this stale copy and show what is stored now.
      this._local={};this._compDirty=false;this._remoteErr=false;this._compConfigSignature=null;
      this._toast(T("Settings changed elsewhere and were reloaded. Please repeat your change."), "error");
      queueMicrotask(()=>this._loadRemote());
    } else {
    this._remoteErr = true; this._compDirty = true;
    this._toast(T("Settings could not be saved") + ": " + tError(error.message || String(error)), "error");
    }
  } finally {
    if(generation===this._compGeneration){this._compSaving = false;
    if (this._compDirty && !this._remoteErr) this._saveYaml();}
  }
};
DeepalS05Card.prototype._saveRemote = function() { this._saveYaml(); };
DeepalS05Card.prototype.connectedCallback = function() {
  companionOriginalConnected.call(this);
  if (this._rawHass) this._loadRemote();
  this._compUnwatch?.(); this._compUnwatch = window.__DEEPAL_COMPANION_UI.watchConnection(() => this._rawHass, () => { this._force?.(); if (!this._compDirty && !this._compSaving) this._loadRemote(); }, () => {
    if (this._compDirty || this._compSaving) return; /* never drop unsaved changes */
    try { const k = "deepal_companion_reload_at", last = Number(sessionStorage.getItem(k)) || 0; if (Date.now() - last < 60000) return; sessionStorage.setItem(k, String(Date.now())); } catch (_) { return; } /* at most once a minute, shared by every card */
    location.reload();
  });
};
DeepalS05Card.prototype.disconnectedCallback = function() {
  this._compEnergyHost?.energyCleanup?.();this._compEnergyHost=null;
  clearTimeout(this._compTimer);
  this._compUnwatch?.(); this._compUnwatch = null;
  if (this._compUnsubscribe) { this._compUnsubscribe(); this._compUnsubscribe = null; }
  if (this._compDirty) this._doSaveYaml();
  companionOriginalDisconnected.call(this);
  I18N.prune();
};
const companionOriginalForce = DeepalS05Card.prototype._force;
DeepalS05Card.prototype._force = function(...args) {
  const result=companionOriginalForce.apply(this,args);
  if(this._compEnergyHost&&!this._compEnergyHost.isConnected){this._compEnergyHost.energyCleanup?.();this._compEnergyHost=null;}
  return result;
};

