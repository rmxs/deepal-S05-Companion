"""Restart-safe charging-session state machine, independent of frontend/Recorder."""
from __future__ import annotations

import math
from uuid import uuid4

GAP = 15 * 60
HOLD = 24 * 3600  # a charge that stops while the cable is still in stays one session this long (a solar dip, a charger pause)
OFFLINE_LIMIT = 6 * 3600  # a charge whose car stays unreachable this long is closed at its last known reading
JUMP = 20  # a single reading this many points above the session's level must be confirmed by the next one


def number(value):
    try:
        result = float(value)
        return result if math.isfinite(result) else None
    except (TypeError, ValueError, OverflowError):
        return None


class ChargingEngine:
    def __init__(self, state=None):
        self.state = state or {"session": None, "off_since": None, "last": None}
        # A state loaded from storage was last written before an update, reload or restart: the time until its first new
        # reading is not known to be charging time (see feed).
        self._reloaded = bool(state)

    def feed(self, now, level, charging, capacity, dc=False, jump=JUMP, plugged=None):
        """Return changed sessions; timestamps in records are milliseconds for the card.

        `plugged` (True when the cable is in, False when it is out, None when the car does not say) keeps a charge one
        session: while the cable stays connected a stop is only a pause, and the charge ends when the cable is removed.
        """
        state = self.state
        reloaded, self._reloaded = self._reloaded, False
        session = state.get("session")
        changed = []
        if session and state.get("last") and now - state["last"] > GAP:
            session.update(e=max(session["s"], state["last"] * 1000), live=False, gap=True)
            changed.append(dict(session))
            session = state["session"] = None
            state["off_since"] = None
            state.pop("unknown_since", None)
            state.pop("hold_since", None)
        level = number(level)
        if level is not None and not 0 <= level <= 100:
            level = None
        if level == 0 and session and (session.get("to") or 0) > 5:
            level = None
        if charging is True and session is None:
            session = {
                "id": uuid4().hex, "s": now * 1000, "e": now * 1000,
                "from": level, "to": level, "kwh": None, "capacity": capacity,
                "live": True, "dc": bool(dc), "gap": False, "active_ms": 0,
            }
            state["session"] = session
        elif session is not None and "active_ms" in session and state.get("last") is not None and state.get("last_charging") is True and charging is not None:
            # Time while charging only (not a hold or pause): the interval since the previous reading counts when that reading was charging.
            # A session that was already active before active_ms existed has no key: it stays without one, so the card shows the session length instead of a partial, wrong charging time.
            gone = max(0, int((now - state["last"]) * 1000))
            if reloaded:  # downtime: kept as unverified time, never confirmed active charging
                session["unverified_ms"] = int(session.get("unverified_ms") or 0) + gone
            else:
                session["active_ms"] = int(session.get("active_ms") or 0) + gone
        if session is None:
            state["last_charging"] = None
        else:
            state["last_charging"] = charging
        if session:
            if charging is not None and state.get("unknown_since") is not None and now - state["unknown_since"] >= GAP:
                session["gap"] = True  # the car answers again, but it was missing for longer than the normal reading gap
            if level is not None:
                if session["from"] is None:
                    session["from"] = level
                top = session["to"] if session["to"] is not None else level
                candidate = state.pop("candidate", None)
                if level > top + jump and not (candidate is not None and level >= candidate - 2):
                    state["candidate"] = level  # one odd high reading (41, 97, 41) is not believed until it repeats
                else:
                    session["to"] = max(top, level)
            if session["from"] is not None and session["to"] is not None:
                session["kwh"] = max(0, session["to"] - session["from"]) * session["capacity"] / 100
            if charging is True:
                state["off_since"] = None
                state.pop("unknown_since", None)
                state.pop("hold_since", None)
                session.pop("held", None)
                session["e"] = max(session["s"], now * 1000)  # never before the start, even if the clock stepped back
                session["dc"] = session["dc"] or bool(dc)
            elif charging is None:
                # The car is unreachable: that is not a stop. The charge stays open and continues when the car reports again.
                state["off_since"] = None
                unknown_since = state.setdefault("unknown_since", now)
                if now - unknown_since >= GAP:
                    # Missing for longer than the normal reading gap: a genuine discontinuity, never a short blip.
                    session["gap"] = True
                if now - unknown_since >= OFFLINE_LIMIT:
                    session["live"] = False
                    state["session"] = None
                    state.pop("unknown_since", None)
                    state.pop("hold_since", None)
            else:
                state.pop("unknown_since", None)
                if plugged is True:
                    # The cable is still in: a stop is a pause (a solar dip, a charger pause), not the end of the charge.
                    state["off_since"] = None
                    if state.get("hold_since") is None:
                        state["hold_since"] = now
                        session["e"] = max(session["s"], now * 1000)
                    session["held"] = True  # stopped with the cable still in: a pause, not a live charge
                    if now - state["hold_since"] >= HOLD:  # the cable was never removed: stop holding after a day
                        session["live"] = False
                        state["session"] = None
                        state.pop("hold_since", None)
                elif plugged is False:
                    # The cable was removed: the charge is over, whatever the pause before it.
                    session["live"] = False
                    state["session"] = None
                    state["off_since"] = None
                    state.pop("hold_since", None)
                else:
                    # The car does not say whether the cable is in: keep the old short-gap rule.
                    state.pop("hold_since", None)
                    if state.get("off_since") is None:
                        state["off_since"] = now
                        session["e"] = max(session["s"], now * 1000)
                    if now - state["off_since"] >= GAP:
                        session["live"] = False
                        state["session"] = None
                        state["off_since"] = None
            changed.append(dict(session))
        state["last"] = now
        return changed
