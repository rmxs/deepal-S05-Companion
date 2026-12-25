/* Security Controls: the Doors (lock) sheet presentation. Stateless: the card keeps the lock confirmation state (_lockAsk),
 * the shared confirm timer, the pending commands and the command dispatcher (_lockPick → _run / _onAction), so this module
 * never sends a command and holds no state. Inputs: the lock entity state, whether a lock command is pending, the vehicle
 * status text and line, and the open question ("lock"/"unlock") if any. */
function lockSheetMarkup({ state, pending, statusText, statusSub, ask: question, late }) {
  const s = state, p = pending, locked = s === "locked", unl = s === "unlocked";
  const text = p ? statusText : locked ? T("Locked") : unl ? T("Unlocked") : s ? s : T("Unavailable");
  const rgb = p ? "var(--ds-warn)" : unl ? "var(--ds-warnlock)" : locked ? "var(--ds-ac)" : "var(--ds-bad)";
  const sub = p ? T("Waiting for confirmation from the vehicle") : statusSub;
  const off = !!p || !(locked || unl);
  const ask = question && !p ? question : null; /* the question opens below the switch inside this window: no second popup */
  const seg = (k, ic, lb, on) => `<button data-lk="${k}" class="${on ? "on" : ""} ${k === "unlock" ? "w" : ""}"${off || ask ? " disabled" : ""}>${ico(ic)}<span>${esc(lb)}</span></button>`;
  const cf = ask ? CONFIRM_TEXT[ask] : null;
  const askBox = cf ? `<div class="lkask ${ask === "unlock" ? "w" : ""}" role="group" aria-label="${esc(T(cf[0]))}"><b>${esc(T(cf[0]))}</b><p>${esc(T(cf[1]))}</p><div class="lkbtn"><button data-lk="no" data-safe>${esc(T("Cancel"))}</button><button data-lk="yes" class="go">${esc(T(ask === "unlock" ? "Unlock" : "Lock"))}</button></div></div>` : late && !p ? `<p class="lkh" role="status">${esc(T("Confirmation expired") + ". " + T("Nothing was sent. Open it again to confirm."))}</p>` : `<p class="lkh">${esc(T("Tap the other side to change"))}</p>`;
  return `${sheetHd(unl ? "unlock" : "lock", T("Doors"))}<div class="lkb ${String(rgb).includes("warn") ? "w" : String(rgb).includes("bad") ? "b" : ""}"><div class="lkt">${esc(text)}</div><div class="lks">${esc(sub)}</div></div>
      <div class="lksw">${seg("lock", "lock", T("Lock"), ask ? ask === "lock" : locked)}${seg("unlock", "unlock", T("Unlock"), ask ? ask === "unlock" : unl)}</div>
      ${askBox}`;
}
