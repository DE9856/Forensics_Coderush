"""Evidence ledger: a hash-chained, append-only record of certificates, meter readings and QR scans (owner: Balaji).

See handoff/ledger.md. Each entry is {seq, ts, kind, data, prev, hash}, where
hash = sha256(canonical JSON of {seq, ts, kind, data, prev}) and entry 0 has prev = "0" * 64.
Editing any entry afterwards breaks the chain at exactly that entry.

    GET /api/ledger?kind=&limit=50&before=   {length, head, entries} newest first; kind filters,
                                             before=<seq> pages back (entries with a smaller seq)
    GET /api/ledger/verify                   recompute every hash and link:
                                             {ok: true, length, head, signatures} or
                                             {ok: false, broken_at, reason, expected, found, ...};
                                             meter entries are also checked with meter.verify_reading

    head()                                   the current head hash, for other features (e.g. alerts)

Stage 1: the genesis chain is built once at import from the CSVs (certificates -> issue,
transfers -> transfer, meter_readings -> meter; e-way bills left out), in a fixed order
(date, kind, id) with ts taken from the data, so the head hash is the same on every machine
and every restart. Nothing here listens to events or changes the live dataset yet.
"""
import hashlib
import json
import math
import threading
import traceback

import checks
import meter
from hub import route

GENESIS_PREV = "0" * 64
KINDS = ("issue", "transfer", "meter", "qr_scan", "recycler_added", "recycler_removed", "score")
MAX_LIMIT = 1000

_CHAIN_LOCK = threading.Lock()    # guards CHAIN; never taken together with hub.LOCK
CHAIN = []                        # list of entry dicts, index == seq
START_BANDS = {}                  # recycler_id -> {"band", "score"} at genesis, for later score diffs
GENESIS = {"ok": False, "error": None, "head": None}


# ------------------------------------------------------------------ hashing
def canonical(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def entry_hash(seq, ts, kind, data, prev):
    body = {"seq": seq, "ts": ts, "kind": kind, "data": data, "prev": prev}
    return hashlib.sha256(canonical(body).encode("utf-8")).hexdigest()


def _plain(v):
    """A JSON-safe plain value with the same canonical form on every machine (numpy, pandas -> str/int/float)."""
    if v is None or isinstance(v, str):
        return v
    if hasattr(v, "strftime"):                       # pandas Timestamp, datetime, date
        return v.strftime("%Y-%m-%d")
    if hasattr(v, "item") and not isinstance(v, (list, tuple, dict)):
        v = v.item()                                 # numpy scalar -> Python scalar
    if isinstance(v, bool):
        return v
    if isinstance(v, int):
        return int(v)
    if isinstance(v, float):
        return None if not math.isfinite(v) else round(v, 6)
    return str(v)


def _append(kind, data, ts):
    """Append one entry. Caller holds _CHAIN_LOCK."""
    seq = len(CHAIN)
    prev = CHAIN[-1]["hash"] if CHAIN else GENESIS_PREV
    data = {k: _plain(v) for k, v in data.items()}
    e = {"seq": seq, "ts": ts, "kind": kind, "data": data, "prev": prev}
    e["hash"] = entry_hash(seq, ts, kind, data, prev)
    CHAIN.append(e)
    return e


def _copy(e):
    return {**e, "data": dict(e["data"])}


def head():
    """The current head hash (64 hex characters), or "" if the chain is empty (genesis failed)."""
    with _CHAIN_LOCK:
        return CHAIN[-1]["hash"] if CHAIN else ""


# ------------------------------------------------------------------ genesis
def _genesis_rows(d):
    """(date, kind, id, ts, data) for every certificate, transfer and meter reading, in the fixed chain order."""
    rows = []
    for r in d["certificates"].itertuples(index=False):
        month = _plain(r.month)
        rows.append((f"{month}-01", "issue", _plain(r.recycler_id), f"{month}-01T00:00:00",
                     {"recycler_id": r.recycler_id, "month": month, "tonnes": r.tonnes_claimed}))
    for r in d["transfers"].itertuples(index=False):
        date = _plain(r.date)
        rows.append((date, "transfer", _plain(r.transfer_id), f"{date}T00:00:00",
                     {"transfer_id": r.transfer_id, "from": r.from_id, "to": r.to_id, "tonnes": r.tonnes,
                      "date": date}))
    for r in d["meter_readings"].itertuples(index=False):
        date = _plain(r.date)[:10]
        rows.append((date, "meter", _plain(r.reading_id), f"{date}T00:00:00",
                     {"reading_id": r.reading_id, "recycler_id": r.recycler_id, "date": date, "kwh": r.kwh,
                      "signature": r.signature}))
    rows.sort(key=lambda x: (x[0], x[1], x[2]))
    return rows


def build_genesis():
    """Rebuild the genesis chain from the CSVs (read-only). Returns the head hash."""
    d = checks.load_data()
    rows = _genesis_rows(d)
    ranking = checks.run_all(d)[0]
    bands = {_plain(r.recycler_id): {"band": _plain(r.band), "score": _plain(r.risk_score)}
             for r in ranking.itertuples()}
    with _CHAIN_LOCK:
        CHAIN.clear()
        for _, kind, _, ts, data in rows:
            _append(kind, data, ts)
        START_BANDS.clear()
        START_BANDS.update(bands)
        h = CHAIN[-1]["hash"] if CHAIN else ""
    GENESIS.update(ok=True, error=None, head=h)
    return h


try:
    build_genesis()
    print(f"[ledger] genesis: {len(CHAIN)} entries, head {GENESIS['head'][:16]}")
except Exception as exc:          # the ledger must never stop the server or other features from starting
    traceback.print_exc()
    with _CHAIN_LOCK:
        CHAIN.clear()
    GENESIS.update(ok=False, error=f"{type(exc).__name__}: {exc}", head=None)
    print("[ledger] genesis FAILED, the chain is empty (see traceback above); the rest of the app runs normally")


# ------------------------------------------------------------------ routes
def _int_arg(req, key, default, lo, hi):
    v = req.query.get(key, "")
    if v == "":
        return default
    try:
        n = int(v)
    except ValueError:
        raise ValueError(f"{key} must be a whole number, not {v!r}")
    return max(lo, min(hi, n))


@route("GET", "/api/ledger")
def list_entries(req):
    kind = req.query.get("kind", "")
    if kind and kind not in KINDS:
        return 400, {"error": f"unknown kind {kind!r}", "kinds": list(KINDS)}
    try:
        limit = _int_arg(req, "limit", 50, 1, MAX_LIMIT)
        before = _int_arg(req, "before", None, 0, 10 ** 12)
    except ValueError as e:
        return 400, {"error": str(e)}
    with _CHAIN_LOCK:
        length, h = len(CHAIN), (CHAIN[-1]["hash"] if CHAIN else "")
        end = length if before is None else min(before, length)
        out = []
        for e in reversed(CHAIN[:end]):
            if not kind or e["kind"] == kind:
                out.append(_copy(e))
                if len(out) >= limit:
                    break
    res = {"length": length, "head": h, "entries": out}
    if GENESIS["error"]:
        res["error"] = "genesis failed: " + GENESIS["error"]
    return res


def _signature_ok(data):
    return meter.verify_reading(data.get("recycler_id"), data.get("date"), data.get("kwh"), data.get("signature"))


@route("GET", "/api/ledger/verify")
def verify(req):
    with _CHAIN_LOCK:
        chain = [_copy(e) for e in CHAIN]
    if GENESIS["error"]:
        return {"ok": False, "broken_at": None, "reason": "genesis failed: " + GENESIS["error"], "length": 0,
                "expected": None, "found": None}
    prev, checked, bad_sigs = GENESIS_PREV, 0, []
    for i, e in enumerate(chain):
        sig = _signature_ok(e["data"]) if e["kind"] == "meter" else None
        if e["kind"] == "meter":
            checked += 1
            if not sig:
                bad_sigs.append(e["seq"])
        problem = None
        if e["seq"] != i:
            problem = ("seq", i, e["seq"])
        elif e["prev"] != prev:
            problem = ("prev link", prev, e["prev"])
        else:
            recomputed = entry_hash(e["seq"], e["ts"], e["kind"], e["data"], e["prev"])
            if recomputed != e["hash"]:
                problem = ("hash mismatch", recomputed, e["hash"])
        if problem:
            reason, expected, found = problem
            res = {"ok": False, "broken_at": i, "reason": reason, "expected": expected, "found": found,
                   "length": len(chain), "kind": e["kind"], "entry": e}
            if sig is not None:
                res["signature_ok"] = sig
            return res
        prev = e["hash"]
    return {"ok": True, "length": len(chain), "head": prev if chain else "",
            "signatures": {"checked": checked, "failed": bad_sigs}}
