"""Shared plumbing for the hackathon features: the live dataset, rescoring, HTTP routes and events.

Each feature is one module in features/, imported automatically by server.py at startup.
A feature adds endpoints with @route and reacts to events with @on, so it never has to edit server.py.

    from hub import route, on, emit, STATE, LOCK, copy_data, rebuild

    @route("POST", "/api/recycler")
    def add_recycler(req):            # req.body = parsed JSON, req.query = {key: first value}
        with LOCK:
            d = copy_data()
            ...append rows to d["recyclers"], d["certificates"], ...
            rebuild(d, reason="judge", context={"notify_email": "judge@example.com"})
                                          # re-runs checks.run_all; fires "recycler_flagged" on a crossing
        return {"ok": True}           # dict/list -> 200 JSON; (code, obj) -> JSON with that status;
                                      # (code, text, content_type) -> raw text

Events fired here:
    recycler_flagged(recycler_id, score, band, previous, reason, context)
        a recycler's score went from below FLAG_SCORE to FLAG_SCORE or above during a rebuild;
        context is the dict the caller passed to rebuild() (e.g. the judge's email), {} if none
    rebuilt(reason, context)
        after every rebuild except the first one at startup
Listeners run in the request thread: anything slow (HTTP calls to n8n) must start its own thread.
"""
import threading
import traceback

from bundle import build_bundle
from checks import load_data

FLAG_SCORE = 30          # same threshold as the "HIGH" band and the audit queue
LOCK = threading.RLock()
STATE = {"d": None, "ranking": None, "bundle": None}
ROUTES = {}              # (METHOD, path) -> handler(req)
_LISTENERS = {}


def route(method, path):
    def deco(fn):
        key = (method.upper(), path)
        if key in ROUTES:
            raise RuntimeError(f"route {key} is registered twice ({ROUTES[key].__module__} and {fn.__module__})")
        ROUTES[key] = fn
        return fn
    return deco


def on(event):
    def deco(fn):
        _LISTENERS.setdefault(event, []).append(fn)
        return fn
    return deco


def emit(event, **payload):
    for fn in _LISTENERS.get(event, []):
        try:
            fn(**payload)
        except Exception:
            print(f"[hub] listener {fn.__module__}.{fn.__name__} failed on {event!r}:")
            traceback.print_exc()


def copy_data():
    """A copy of the live dataset to modify and pass to rebuild(). Never modify STATE['d'] in place."""
    with LOCK:
        return {k: v.copy() for k, v in STATE["d"].items()}


def rebuild(d=None, reason="manual", context=None):
    """Re-run all checks on d (default: the live dataset), make it live, and fire events. Returns the new bundle."""
    context = context or {}
    with LOCK:
        d = STATE["d"] if d is None else d
        bundle, ranking = build_bundle(d)
        old = STATE["ranking"]
        STATE.update(d=d, ranking=ranking, bundle=bundle)
    if old is None:
        return bundle
    before = dict(zip(old.recycler_id, old.risk_score))
    for r in ranking.itertuples():
        prev = float(before.get(r.recycler_id, 0.0))
        if prev < FLAG_SCORE <= r.risk_score:
            emit("recycler_flagged", recycler_id=r.recycler_id, score=float(r.risk_score), band=r.band,
                 previous=prev, reason=reason, context=context)
    emit("rebuilt", reason=reason, context=context)
    return bundle


def reset():
    """Reload the CSVs, dropping every live change (judge recyclers, live QR scans)."""
    return rebuild(load_data(), reason="reset")


def start():
    """First build at server start. Fires no events."""
    return rebuild(load_data(), reason="startup")
