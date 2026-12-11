"""Evidence ledger: a hash-chained, append-only record of certificates, meter readings and QR scans (owner: Balaji).

See handoff/ledger.md. Each entry is {seq, ts, kind, data, prev, hash}, where
hash = sha256(canonical JSON of {seq, ts, kind, data, prev}) and entry 0 has prev = "0" * 64.
Editing any entry afterwards breaks the chain at exactly that entry.

    GET  /api/ledger?kind=&limit=50&before=   {length, head, entries} newest first; kind filters,
                                              before=<seq> pages back (entries with a smaller seq)
    GET  /api/ledger/verify                   recompute every hash and link:
                                              {ok: true, length, head, signatures, witnesses, witness_ok, tampered} or
                                              {ok: false, broken_at, reason, expected, found, signature_ok (meter), ...};
                                              meter entries are checked with meter.verify_reading, and every
                                              witness {length, head} is compared with the chain (ok per witness)
    GET  /api/ledger/certificate?id=T00001    a certificate lot (one transfer_id; 1 certificate = 1 t):
                                              {id, tonnes, issued_by, history, holder}; 404 if unknown
    POST /api/ledger/transfer {id, from, to}  sell a lot: 404 unknown lot or buyer, 400 from == to,
                                              409 if `from` isn't the current holder; on success appends a
                                              transfer entry (via "ledger"). Ledger only: no rescoring, no data change.
    POST /api/ledger/tamper {seq, field, value}   DEMO: change entry.data[field] without re-hashing (undoable)
    POST /api/ledger/rewrite                  DEMO: an insider re-hashes everything from the first tampered entry,
                                              so the chain checks out again; only the witnesses still catch it
    POST /api/ledger/untamper                 restore every original value and re-hash; the head is back as before
    POST /api/ledger/anchor                   publish {length, head} in a 0-value self-transaction on Polygon Amoy
                                              (testnet), in a background thread: 202 {status: "pending", length, head};
                                              an anchor already pending is returned instead; one per 10 s (429)
    GET  /api/ledger/anchor                   {configured, reason, address, balance_pol, network, status
                                              (off|ready|pending|confirmed|failed|offline), current, anchors: [{length,
                                              head, tx, block, at, explorer, status, error}]}; a confirmed anchor
                                              becomes a witness, and verify re-reads it from the chain (chain_checked)

    head()          the current head hash, for other features (alerts)
    witness(via)    record the current {length, head} as held by someone outside the server (e.g. an alert email)

Genesis is built at import from the CSVs (certificates -> issue, transfers -> transfer, meter_readings -> meter;
e-way bills left out), in a fixed order (date, kind, id) with ts from the data, so the head hash is the same on
every machine and every restart. Live entries come from hub's "rebuilt" event:
    judge         recycler_added, then issue / transfer entries the chain doesn't hold yet
    judge_delete  recycler_removed (nothing is ever removed or edited: append-only)
    qr            qr_scan (code, material, grams, kg from qr.py's rebuild context)
    reset         genesis again (same head), tamper state, ledger sales and later witnesses dropped
                  (Amoy anchors of the genesis state stay witnesses; later ones are kept as "before reset")
    any but reset score entries for every recycler whose band changed

Polygon Amoy anchor settings (environment / .env, read when used; the key is never printed, logged or returned):
    AMOY_RPC_URL, AMOY_PRIVATE_KEY (64 hex chars), AMOY_AUTO_ANCHOR=1 to anchor once at startup.
    Needs the optional eth-account package for signing; without it (or without a valid key) the anchor is "off"
    and everything else works. Every send first checks eth_chainId == 80002 (Amoy) and refuses otherwise.
"""
import datetime as dt
import hashlib
import json
import math
import os
import re
import threading
import time
import traceback
import urllib.error
import urllib.request

import checks
import meter
from hub import LOCK, STATE, on, route

GENESIS_PREV = "0" * 64
KINDS = ("issue", "transfer", "meter", "qr_scan", "recycler_added", "recycler_removed", "score")
MAX_LIMIT = 1000
PROTECTED = ("seq", "ts", "kind", "prev", "hash")

# Lock order: hub.LOCK may be held while taking _CHAIN_LOCK (rebuilt listeners run inside judge's hub.LOCK),
# never the other way round. Routes snapshot hub.STATE first, then take _CHAIN_LOCK.
_CHAIN_LOCK = threading.Lock()
CHAIN = []                  # list of entry dicts, index == seq
START_BANDS = {}            # recycler_id -> {"band", "score"} at genesis
LAST_BANDS = {}             # recycler_id -> band, as last recorded (starts as START_BANDS)
KNOWN_RECYCLERS = set()     # recycler ids the chain holds (genesis data + recycler_added - recycler_removed)
KNOWN_CLAIMS = set()        # (recycler_id, month) with an issue entry
KNOWN_TRANSFERS = set()     # transfer_ids with a transfer entry (live lots)
LOTS = {}                   # transfer_id -> {tonnes, issued_by, holder, date, seq, history: [seq], void}
TAMPERED = {}               # seq -> {field: original value}
REWRITTEN_FROM = [None]     # lowest seq an insider re-hashed from (demo), or None
WITNESSES = []              # [{length, head, at, via}]
GENESIS = {"ok": False, "error": None, "head": None}
_ANCHOR_LOCK = threading.Lock()   # guards ANCHOR; never held while taking _CHAIN_LOCK
ANCHOR = {"anchors": [], "last_start": 0.0, "generation": 0, "balance": None, "balance_at": 0.0,
          "balance_err": None, "onchain": {}}   # onchain: tx -> (length, head) read back from Polygon (immutable)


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


def _now():
    return dt.datetime.now().isoformat(timespec="seconds")


def _append(kind, data, ts=None):
    """Append one entry. Caller holds _CHAIN_LOCK."""
    seq = len(CHAIN)
    prev = CHAIN[-1]["hash"] if CHAIN else GENESIS_PREV
    ts = ts or _now()
    data = {k: _plain(v) for k, v in data.items()}
    e = {"seq": seq, "ts": ts, "kind": kind, "data": data, "prev": prev}
    e["hash"] = entry_hash(seq, ts, kind, data, prev)
    CHAIN.append(e)
    _track(e)
    return e


def _track(e):
    """Keep the lookup sets and certificate-lot holders in step with an appended entry. Caller holds _CHAIN_LOCK."""
    k, x = e["kind"], e["data"]
    if k == "issue":
        KNOWN_CLAIMS.add((x["recycler_id"], x["month"]))
    elif k == "recycler_added":
        KNOWN_RECYCLERS.add(x["recycler_id"])
    elif k == "transfer":
        tid = x["transfer_id"]
        lot = LOTS.get(tid)
        if x.get("via") == "ledger" and lot and not lot["void"]:
            lot.update(holder=x["to"], date=x["date"], seq=e["seq"])
            lot["history"].append(e["seq"])
        else:                                        # a lot first seen in the data (genesis or judge mode)
            KNOWN_TRANSFERS.add(tid)
            LOTS[tid] = {"tonnes": x["tonnes"], "issued_by": x["from"], "first_buyer": x["to"], "holder": x["to"],
                         "date": x["date"], "seq": e["seq"], "history": [e["seq"]], "void": None}
    elif k == "recycler_removed":
        rid = x["recycler_id"]
        KNOWN_RECYCLERS.discard(rid)
        for key in [c for c in KNOWN_CLAIMS if c[0] == rid]:
            KNOWN_CLAIMS.discard(key)
        for tid, lot in LOTS.items():
            if lot["void"]:
                continue
            if rid in (lot["issued_by"], lot["first_buyer"]):    # its row left the data with the recycler
                KNOWN_TRANSFERS.discard(tid)         # if the id comes back (a new judge recycler), it's a new lot
                lot["void"] = {"recycler_id": rid, "seq": e["seq"]}
            elif lot["holder"] == rid:               # sold to it on the ledger: the lot stays, but can't move
                lot["void"] = {"recycler_id": rid, "seq": e["seq"]}


def _copy(e):
    return {**e, "data": dict(e["data"])}


def head():
    """The current head hash (64 hex characters), or "" if the chain is empty (genesis failed)."""
    with _CHAIN_LOCK:
        return CHAIN[-1]["hash"] if CHAIN else ""


def witness(via, length=None, head=None, tx=None):
    """Record the current {length, head} as now held outside the server (an alert email, a printout, a judge's
    phone). A later rewrite of the chain can't change that copy, so verify() catches it. Returns the record.
    length/head default to the current chain; tx marks a Polygon Amoy anchor (verify re-reads it on-chain)."""
    with _CHAIN_LOCK:
        if length is None:
            length, head = len(CHAIN), (CHAIN[-1]["hash"] if CHAIN else "")
        w = {"length": int(length), "head": str(head), "at": _now(), "via": str(via)}
        if tx:
            w["tx"] = str(tx)
        WITNESSES.append(w)
        return dict(w)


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
    """(Re)build the genesis chain from the CSVs (read-only) and drop all live state. Returns the head hash."""
    d = checks.load_data()
    rows = _genesis_rows(d)
    ranking = checks.run_all(d)[0]
    bands = {_plain(r.recycler_id): {"band": _plain(r.band), "score": _plain(r.risk_score)}
             for r in ranking.itertuples()}
    with _CHAIN_LOCK:
        for s in (CHAIN, KNOWN_CLAIMS, KNOWN_TRANSFERS, LOTS, TAMPERED, START_BANDS, LAST_BANDS):
            s.clear()
        REWRITTEN_FROM[0] = None
        KNOWN_RECYCLERS.clear()
        KNOWN_RECYCLERS.update(_plain(x) for x in d["recyclers"].recycler_id)
        for _, kind, _, ts, data in rows:
            _append(kind, data, ts)
        START_BANDS.update(bands)
        LAST_BANDS.update({k: v["band"] for k, v in bands.items()})
        h = CHAIN[-1]["hash"] if CHAIN else ""
        # keep the startup witness, and Amoy anchors of the genesis state (they still match);
        # later witnesses described live entries that are now gone
        kept = [w for i, w in enumerate(WITNESSES) if i == 0 or
                (w.get("tx") and 0 < w["length"] <= len(CHAIN) and CHAIN[w["length"] - 1]["hash"] == w["head"])]
        WITNESSES[:] = kept
        if not WITNESSES:
            WITNESSES.append({"length": len(CHAIN), "head": h, "at": _now(), "via": "server start log"})
        kept_tx = {w["tx"] for w in WITNESSES if w.get("tx")}
    with _ANCHOR_LOCK:
        ANCHOR["generation"] += 1                    # an anchor still in flight belongs to the old chain
        for a in ANCHOR["anchors"]:
            if a.get("tx") and a["status"] == "confirmed" and a["tx"] not in kept_tx:
                a["before_reset"] = True
    GENESIS.update(ok=True, error=None, head=h)
    return h


def _genesis_failed(exc):
    traceback.print_exc()
    with _CHAIN_LOCK:
        CHAIN.clear()
    GENESIS.update(ok=False, error=f"{type(exc).__name__}: {exc}", head=None)
    print("[ledger] genesis FAILED, the chain is empty (see traceback above); the rest of the app runs normally")


try:
    build_genesis()
    print(f"[ledger] genesis: {len(CHAIN)} entries, head {GENESIS['head'][:16]}")
except Exception as exc:          # the ledger must never stop the server or other features from starting
    _genesis_failed(exc)


# ------------------------------------------------------------------ live entries
def _snapshot():
    """The live dataset and ranking. Takes hub.LOCK (re-entrant), so call it BEFORE taking _CHAIN_LOCK."""
    with LOCK:
        return STATE["d"], STATE["ranking"]


def _judge_diff(d):
    """(kind, data) for whatever the live data holds that the chain doesn't yet, in order: recycler_added, issue,
    transfer. Pure: appends nothing. Caller holds _CHAIN_LOCK. Once appended, the same diff returns nothing."""
    out = []
    for r in sorted(d["recyclers"].itertuples(index=False), key=lambda r: str(r.recycler_id)):
        if _plain(r.recycler_id) not in KNOWN_RECYCLERS:
            out.append(("recycler_added", {"recycler_id": r.recycler_id, "name": r.name, "state": r.state,
                                           "sanctioned_load_kw": r.sanctioned_load_kw}))
    certs = sorted(((_plain(r.month), _plain(r.recycler_id), r.tonnes_claimed)
                    for r in d["certificates"].itertuples(index=False)), key=lambda x: (x[0], x[1]))
    for month, rid, tonnes in certs:
        if (rid, month) not in KNOWN_CLAIMS:
            out.append(("issue", {"recycler_id": rid, "month": month, "tonnes": tonnes}))
    trans = sorted(((_plain(r.date), _plain(r.transfer_id), r) for r in d["transfers"].itertuples(index=False)),
                   key=lambda x: (x[0], x[1]))
    for date, tid, r in trans:
        if tid not in KNOWN_TRANSFERS:
            out.append(("transfer", {"transfer_id": tid, "from": r.from_id, "to": r.to_id, "tonnes": r.tonnes,
                                     "date": date}))
    return out


def _score_changes(ranking, reason):
    """([(kind, data)] score entries for every band change since the last record, the new band map).
    Pure: appends nothing. Caller holds _CHAIN_LOCK."""
    out, live = [], {}
    for r in ranking.itertuples():
        rid, band = _plain(r.recycler_id), _plain(r.band)
        live[rid] = band
        if LAST_BANDS.get(rid) != band:
            out.append(("score", {"recycler_id": rid, "from_band": LAST_BANDS.get(rid), "to_band": band,
                                  "score": r.risk_score, "reason": reason}))
    return out, live


@on("rebuilt")
def _on_rebuilt(reason, context):
    try:
        if reason == "reset":
            try:
                build_genesis()
            except Exception as exc:
                _genesis_failed(exc)
            return
        if GENESIS["error"]:
            return                                   # no chain to extend; reset retries the genesis
        context = context or {}
        d, ranking = _snapshot()                     # hub.LOCK first, released before _CHAIN_LOCK
        if d is None or ranking is None:
            return
        with _CHAIN_LOCK:
            # work out every new entry first, so a failure appends nothing rather than half a change
            new = []
            if reason == "judge":
                new = _judge_diff(d)
            elif reason == "judge_delete" and context.get("recycler_id"):
                new = [("recycler_removed", {"recycler_id": context["recycler_id"]})]
            elif reason == "qr":
                new = [("qr_scan", {k: context.get(k) for k in ("brand_id", "serial", "code", "material", "grams", "kg")})]
            scores, bands = _score_changes(ranking, reason)
            new = [(k, {f: _plain(v) for f, v in x.items()}) for k, x in new + scores]
            for kind, data in new:
                _append(kind, data)
            LAST_BANDS.clear()
            LAST_BANDS.update(bands)
    except Exception:
        print(f"[ledger] rebuilt listener failed on reason {reason!r} (the rest of the app is unaffected):")
        traceback.print_exc()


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


def _genesis_error():
    return (503, {"error": "genesis failed: " + GENESIS["error"]}) if GENESIS["error"] else None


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
        witnesses = [dict(w) for w in WITNESSES]
        tampered = sorted(TAMPERED)
    if GENESIS["error"]:
        return {"ok": False, "broken_at": None, "reason": "genesis failed: " + GENESIS["error"], "length": 0,
                "expected": None, "found": None, "witnesses": [], "witness_ok": False, "tampered": []}
    deadline = time.monotonic() + VERIFY_NET_BUDGET_S
    for w in witnesses:                              # what outsiders hold vs what the chain says now
        length, head = w["length"], w["head"]
        if w.get("tx"):                              # Polygon Amoy: re-read the public copy, not ours
            w["explorer"] = EXPLORER_TX + w["tx"]
            onchain = _onchain_anchor(w["tx"], deadline)
            w["chain_checked"] = onchain is not None
            if onchain is not None:
                length, head = onchain
                w["onchain"] = {"length": length, "head": head}
        w["ok"] = 0 < length <= len(chain) and chain[length - 1]["hash"] == head
    common = {"length": len(chain), "witnesses": witnesses, "witness_ok": all(w["ok"] for w in witnesses),
              "tampered": tampered}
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
                   "kind": e["kind"], "entry": e, **common}
            if sig is not None:
                res["signature_ok"] = sig
            return res
        prev = e["hash"]
    return {"ok": True, "head": prev if chain else "", "signatures": {"checked": checked, "failed": bad_sigs},
            **common}


def _names():
    """id -> display name for every live brand and recycler (snapshot; takes hub.LOCK, so before _CHAIN_LOCK)."""
    d, _ = _snapshot()
    names = {_plain(r.brand_id): _plain(r.name) for r in d["brands"].itertuples(index=False)}
    names.update({_plain(r.recycler_id): _plain(r.name) for r in d["recyclers"].itertuples(index=False)})
    return names


def _lot_view(tid, lot, names):
    """Caller holds _CHAIN_LOCK."""
    who = lambda i: {"id": i, "name": names.get(i, i)}
    return {"id": tid, "unit": "certificate lot (1 certificate = 1 t)", "tonnes": lot["tonnes"],
            "issued_by": who(lot["issued_by"]),
            "holder": {**who(lot["holder"]), "since": lot["date"], "seq": lot["seq"]},
            "void": lot["void"], "history": [_copy(CHAIN[s]) for s in lot["history"]]}


@route("GET", "/api/ledger/certificate")
def certificate(req):
    tid = (req.query.get("id") or "").strip().upper()
    if not tid:
        return 400, {"error": "Say which certificate lot: /api/ledger/certificate?id=T00001"}
    names = _names()
    with _CHAIN_LOCK:
        lot = LOTS.get(tid)
        if lot is None:
            return 404, {"error": f"Unknown certificate lot {tid}."}
        return _lot_view(tid, lot, names)


@route("POST", "/api/ledger/transfer")
def transfer(req):
    b = req.body if isinstance(req.body, dict) else {}
    tid, frm, to = (str(b.get(k) or "").strip().upper() for k in ("id", "from", "to"))
    if not (tid and frm and to):
        return 400, {"error": "Send {id, from, to}, e.g. {\"id\": \"T00001\", \"from\": \"R09\", \"to\": \"B01\"}."}
    err = _genesis_error()
    if err:
        return err
    names = _names()                                 # live brands and recyclers
    if to not in names:
        return 404, {"error": f"Unknown buyer {to}: use a brand B01-B06 or a live recycler."}
    if frm == to:
        return 400, {"error": f"{frm} can't sell lot {tid} to itself."}
    with _CHAIN_LOCK:
        lot = LOTS.get(tid)
        if lot is None:
            return 404, {"error": f"Unknown certificate lot {tid}."}
        if lot["void"]:
            v = lot["void"]
            return 409, {"error": "void", "message": f"Refused: lot {tid} was voided when {v['recycler_id']} "
                         f"was removed (ledger entry #{v['seq']}).", "lot": _lot_view(tid, lot, names)}
        if frm != lot["holder"]:
            return 409, {"error": "not the holder",
                         "message": f"Refused: lot {tid} was already sold to {names.get(lot['holder'], lot['holder'])} "
                                    f"on {lot['date']} (ledger entry #{lot['seq']}).",
                         "holder": lot["holder"], "since": lot["date"], "seq": lot["seq"],
                         "lot": _lot_view(tid, lot, names)}
        e = _append("transfer", {"transfer_id": tid, "from": frm, "to": to, "tonnes": lot["tonnes"],
                                 "date": dt.date.today().isoformat(), "via": "ledger"})
        return {"ok": True, "message": f"Lot {tid} ({lot['tonnes']} t) sold by {names.get(frm, frm)} to "
                                       f"{names.get(to, to)}: ledger entry #{e['seq']}.",
                "entry": _copy(e), "lot": _lot_view(tid, lot, names)}


@route("POST", "/api/ledger/tamper")
def tamper(req):
    b = req.body if isinstance(req.body, dict) else {}
    seq, field, value = b.get("seq"), b.get("field"), b.get("value")
    if isinstance(seq, bool) or not isinstance(seq, (int, str)) or not str(seq).strip().isdigit():
        return 400, {"error": "seq must be an entry number."}
    seq = int(seq)
    if not isinstance(field, str) or field in PROTECTED:
        return 400, {"error": f"field must be one of the entry's data fields, never {', '.join(PROTECTED)}."}
    with _CHAIN_LOCK:
        if not 0 <= seq < len(CHAIN):
            return 400, {"error": f"No entry #{seq}: the chain has {len(CHAIN)} entries (0-{len(CHAIN) - 1})."}
        e = CHAIN[seq]
        if field not in e["data"]:
            return 400, {"error": f"Entry #{seq} ({e['kind']}) has no field {field!r}; "
                                  f"its fields are {', '.join(sorted(e['data']))}."}
        old = e["data"][field]
        if isinstance(old, (int, float)) and not isinstance(old, bool):
            try:
                new = float(value)
            except (TypeError, ValueError):
                return 400, {"error": f"{field} is a number; {value!r} isn't."}
            if isinstance(value, bool) or not math.isfinite(new):
                return 400, {"error": f"{field} is a number; {value!r} isn't."}
        elif value is None or isinstance(value, (dict, list)):
            return 400, {"error": "value must be text or a number."}
        else:
            new = str(value)
        TAMPERED.setdefault(seq, {}).setdefault(field, old)   # keep the very first original
        e["data"][field] = new                               # no re-hash: like editing the database directly
        return {"ok": True, "seq": seq, "field": field, "original": TAMPERED[seq][field], "value": new,
                "entry": _copy(e)}


def _rehash_from(start):
    """Recompute prev/hash from entry `start` to the end. Caller holds _CHAIN_LOCK."""
    for i in range(start, len(CHAIN)):
        e = CHAIN[i]
        e["prev"] = CHAIN[i - 1]["hash"] if i else GENESIS_PREV
        e["hash"] = entry_hash(e["seq"], e["ts"], e["kind"], e["data"], e["prev"])
    return len(CHAIN) - start


@route("POST", "/api/ledger/rewrite")
def rewrite(req):
    with _CHAIN_LOCK:
        if not TAMPERED:
            return 400, {"error": "Nothing to rewrite: tamper with an entry first."}
        start = min(TAMPERED)
        n = _rehash_from(start)
        REWRITTEN_FROM[0] = start if REWRITTEN_FROM[0] is None else min(start, REWRITTEN_FROM[0])
        return {"ok": True, "from_seq": start, "rehashed": n, "head": CHAIN[-1]["hash"],
                "note": "Every hash from the tampered entry on was recomputed, so the chain checks out again. "
                        "Copies of the head held outside the server (witnesses) no longer match."}


@route("POST", "/api/ledger/untamper")
def untamper(req):
    with _CHAIN_LOCK:
        touched = list(TAMPERED) + ([REWRITTEN_FROM[0]] if REWRITTEN_FROM[0] is not None else [])
        if not touched:
            return {"ok": True, "restored": 0, "head": CHAIN[-1]["hash"] if CHAIN else ""}
        n = 0
        for seq, fields in TAMPERED.items():
            for field, old in fields.items():
                CHAIN[seq]["data"][field] = old
                n += 1
        start = min(touched)
        _rehash_from(start)
        TAMPERED.clear()
        REWRITTEN_FROM[0] = None
        return {"ok": True, "restored": n, "rehashed_from": start, "head": CHAIN[-1]["hash"]}


# ------------------------------------------------------------------ public anchor: Polygon Amoy
# The head hash goes into a 0-value transaction from our wallet to itself on the Polygon Amoy testnet, so a copy
# of {length, head} sits on a public chain we can't rewrite. Only those 40 bytes are published, no company data.
# The private key is read from the environment when needed and never printed, logged, returned or stored.
AMOY_CHAIN_ID = 80002
NETWORK = "Polygon Amoy (testnet)"
EXPLORER_TX = "https://amoy.polygonscan.com/tx/"
EXPLORER_ADDR = "https://amoy.polygonscan.com/address/"
MAGIC = b"EPRL"
RPC_TIMEOUT_S = 10
VERIFY_NET_BUDGET_S = 5.5          # verify() spends at most this long on the network in total
ANCHOR_MIN_GAP_S = 10
BALANCE_TTL_S = 30
RECEIPT_WAIT_S = 60
_HEX64 = re.compile(r"^[0-9a-fA-F]{64}$")


class Offline(Exception):
    """The RPC couldn't be reached (no internet, DNS, refused, timeout)."""


class RpcError(Exception):
    """The RPC answered with an error."""


def _secrets():
    return [v for v in (os.environ.get("AMOY_PRIVATE_KEY", "").strip(), os.environ.get("AMOY_RPC_URL", "").strip()) if v]


def _scrub(text):
    """Remove the private key (with or without 0x, any case) and the RPC URL (it may hold an API key) from text."""
    text = str(text)
    for secret in _secrets():
        for v in {secret, secret[2:] if secret.lower().startswith("0x") else "0x" + secret}:
            if len(v) >= 8:
                text = re.sub(re.escape(v), "[redacted]", text, flags=re.I)
    return text[:300]


def _config():
    """(key, address, reason). key/address are None when the anchor is off; reason says why in plain words."""
    k = os.environ.get("AMOY_PRIVATE_KEY", "").strip()
    bare = k[2:] if k.lower().startswith("0x") else k
    if not _HEX64.match(bare):
        return None, None, "no valid AMOY_PRIVATE_KEY"
    if not os.environ.get("AMOY_RPC_URL", "").strip():
        return None, None, "AMOY_RPC_URL is not set"
    try:
        from eth_account import Account
    except Exception:
        return None, None, "eth-account is not installed (pip install eth-account)"
    try:
        return "0x" + bare, Account.from_key("0x" + bare).address, None
    except Exception:
        return None, None, "no valid AMOY_PRIVATE_KEY"


def _rpc(method, params, timeout=RPC_TIMEOUT_S):
    url = os.environ.get("AMOY_RPC_URL", "").strip()
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    req = urllib.request.Request(url, data=body, method="POST", headers={
        "Content-Type": "application/json", "User-Agent": "epr-ledger/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            res = json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise RpcError(f"the RPC answered HTTP {e.code}")
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise Offline("can't reach the Polygon Amoy RPC (no internet?)") from None
    except ValueError:
        raise RpcError("the RPC sent something that isn't JSON")
    if res.get("error"):
        err = res["error"]
        raise RpcError(_scrub(err.get("message") if isinstance(err, dict) else err))
    return res.get("result")


def anchor_data(length, head):
    """The 40 bytes we publish: b"EPRL" + 4-byte big-endian chain length + 32-byte head hash, as 0x-hex."""
    return "0x" + MAGIC.hex() + int(length).to_bytes(4, "big").hex() + head.lower()


def decode_anchor(data):
    """(length, head) from a transaction's input, or None if it isn't one of ours."""
    d = (data or "").lower().removeprefix("0x")
    if len(d) != 80 or not d.startswith(MAGIC.hex()):
        return None
    return int(d[8:16], 16), d[16:]


def _onchain_anchor(tx, deadline):
    """Read tx back from Polygon and decode it: (length, head), or None if offline / out of time / not found.
    A mined transaction can't change, so the answer is cached."""
    with _ANCHOR_LOCK:
        if tx in ANCHOR["onchain"]:
            return ANCHOR["onchain"][tx]
    left = deadline - time.monotonic()
    if left < 0.5 or not os.environ.get("AMOY_RPC_URL"):
        return None
    try:
        t = _rpc("eth_getTransactionByHash", [tx], timeout=min(5, left))
    except (Offline, RpcError):
        return None
    if not t or not t.get("blockNumber"):
        return None
    got = decode_anchor(t.get("input"))
    if got is None:
        got = (0, "not an EPRL anchor")
    with _ANCHOR_LOCK:
        ANCHOR["onchain"][tx] = got
    return got


def _balance(address, force=False):
    """(balance in POL or None, error or None), cached for BALANCE_TTL_S (failures too, so offline stays fast)."""
    with _ANCHOR_LOCK:
        fresh = time.monotonic() - ANCHOR["balance_at"] < BALANCE_TTL_S
        if fresh and not force:
            return ANCHOR["balance"], ANCHOR["balance_err"]
    bal, err = None, None
    try:
        bal = int(_rpc("eth_getBalance", [address, "latest"], timeout=4), 16) / 1e18
    except (Offline, RpcError) as e:
        err = e
    except Exception as e:
        err = RpcError(_scrub(e))
    with _ANCHOR_LOCK:
        ANCHOR.update(balance=bal, balance_err=err, balance_at=time.monotonic())
    return bal, err


def _set(a, **kw):
    with _ANCHOR_LOCK:
        a.update(kw)


def _send_anchor(a, key, address):
    """Background thread: build, sign, send and confirm one anchor transaction. Never raises."""
    from eth_account import Account
    try:
        chain_id = _rpc("eth_chainId", [])
        if int(chain_id, 16) != AMOY_CHAIN_ID:
            return _set(a, status="failed", error=f"the RPC is not Polygon Amoy (chain id {int(chain_id, 16)}); "
                                                  "refusing to send")
        data = anchor_data(a["length"], a["head"])
        call = {"from": address, "to": address, "value": "0x0", "data": data}
        gas = int(int(_rpc("eth_estimateGas", [call]), 16) * 1.2)
        gas_price = int(_rpc("eth_gasPrice", []), 16)
        bal = int(_rpc("eth_getBalance", [address, "latest"]), 16)
        if bal < gas * gas_price:
            return _set(a, status="failed", error=f"the wallet has {bal / 1e18:.4f} test POL, not enough for gas: "
                                                  "top it up from a Polygon Amoy faucet")
        tx_hash = None
        for attempt in (1, 2):                       # the wallet is shared with another app: retry once on a nonce clash
            nonce = int(_rpc("eth_getTransactionCount", [address, "pending"]), 16)
            tx = {"nonce": nonce, "gasPrice": gas_price, "gas": gas, "to": address, "value": 0, "data": data,
                  "chainId": AMOY_CHAIN_ID}
            signed = Account.sign_transaction(tx, key)
            raw = getattr(signed, "raw_transaction", None) or getattr(signed, "rawTransaction")
            raw = raw.hex() if hasattr(raw, "hex") else str(raw)
            try:
                tx_hash = _rpc("eth_sendRawTransaction", [raw if raw.startswith("0x") else "0x" + raw])
                break
            except RpcError as e:
                msg = str(e).lower()
                if attempt == 1 and ("nonce" in msg or "already known" in msg or "replacement" in msg):
                    continue
                raise
        _set(a, tx=tx_hash, explorer=EXPLORER_TX + tx_hash)
        print(f"[ledger] anchor sent: {tx_hash} (length {a['length']}), waiting for a block")
        t0 = time.monotonic()
        while True:
            time.sleep(2 if time.monotonic() - t0 < RECEIPT_WAIT_S else 10)
            if time.monotonic() - t0 > RECEIPT_WAIT_S and a["status"] == "pending":
                _set(a, status="failed", error="not mined within 60 s; it may still confirm (see the explorer)")
            if time.monotonic() - t0 > 5 * 60:
                return
            try:
                rc = _rpc("eth_getTransactionReceipt", [tx_hash])
            except (Offline, RpcError):
                continue
            if not rc:
                continue
            if int(rc.get("status", "0x0"), 16) != 1:
                return _set(a, status="failed", block=int(rc["blockNumber"], 16), error="the transaction failed on-chain")
            block = int(rc["blockNumber"], 16)
            with _ANCHOR_LOCK:
                stale = a["generation"] != ANCHOR["generation"]
                a.update(status="confirmed", block=block, error=None, confirmed_at=_now())
                if stale:
                    a["before_reset"] = True
                ANCHOR["onchain"][tx_hash] = (a["length"], a["head"])
                ANCHOR["balance_at"] = 0.0           # refresh the balance on the next GET
            if not stale:
                witness(f"Polygon Amoy tx {tx_hash[:10]}…", length=a["length"], head=a["head"], tx=tx_hash)
            print(f"[ledger] anchor confirmed: {tx_hash} in block {block}")
            return
    except Offline as e:
        _set(a, status="offline", error=str(e))
    except RpcError as e:
        _set(a, status="failed", error=_scrub(e))
    except Exception as e:                           # never let a key or URL escape in a traceback
        _set(a, status="failed", error=_scrub(f"{type(e).__name__}: {e}"))
    print(f"[ledger] anchor {a['status']}: {a.get('error')}")


def _public(a):
    keys = ("length", "head", "tx", "block", "at", "confirmed_at", "explorer", "status", "error", "before_reset")
    return {k: a.get(k) for k in keys}


def anchor_now():
    """Start anchoring the current head in the background. Returns (http status, body); never touches the network."""
    key, address, reason = _config()
    if not key:
        return 409, {"status": "off", "reason": reason}
    with _CHAIN_LOCK:
        length, head = len(CHAIN), (CHAIN[-1]["hash"] if CHAIN else "")
    if not length:
        return 409, {"status": "failed", "reason": "the chain is empty"}
    with _ANCHOR_LOCK:
        pending = next((a for a in ANCHOR["anchors"] if a["status"] == "pending"), None)
        if pending:
            return 202, _public(pending)
        wait = ANCHOR_MIN_GAP_S - (time.monotonic() - ANCHOR["last_start"])
        if wait > 0:
            return 429, {"error": f"One anchor per {ANCHOR_MIN_GAP_S} s: try again in {wait:.0f} s.",
                         "latest": _public(ANCHOR["anchors"][-1]) if ANCHOR["anchors"] else None}
        a = {"length": length, "head": head, "tx": None, "block": None, "at": _now(), "explorer": None,
             "status": "pending", "error": None, "generation": ANCHOR["generation"]}
        ANCHOR["anchors"].append(a)
        ANCHOR["last_start"] = time.monotonic()
    threading.Thread(target=_send_anchor, args=(a, key, address), daemon=True, name="ledger-anchor").start()
    return 202, _public(a)


@route("POST", "/api/ledger/anchor")
def anchor_post(req):
    return anchor_now()


@route("GET", "/api/ledger/anchor")
def anchor_get(req):
    key, address, reason = _config()
    with _ANCHOR_LOCK:
        anchors = [_public(a) for a in reversed(ANCHOR["anchors"])]
    res = {"configured": bool(key), "network": NETWORK, "address": address,
           "address_url": EXPLORER_ADDR + address if address else None, "balance_pol": None,
           "current": anchors[0] if anchors else None, "anchors": anchors}
    if not key:
        return {**res, "status": "off", "reason": reason}
    bal, err = _balance(address)
    res["balance_pol"] = None if bal is None else round(bal, 6)
    if anchors and anchors[0]["status"] == "pending":
        res["status"] = "pending"
    elif isinstance(err, Offline):
        res.update(status="offline", reason=str(err))
    elif anchors:
        res["status"] = anchors[0]["status"]
    else:
        res["status"] = "ready"
    if err and "reason" not in res:
        res["reason"] = _scrub(err)
    return res


if os.environ.get("AMOY_AUTO_ANCHOR", "").strip() == "1" and GENESIS["ok"]:
    try:
        _code, _body = anchor_now()
        print(f"[ledger] auto-anchor at startup: {_body.get('status')}"
              + (f" ({_body.get('reason')})" if _body.get("reason") else ""))
    except Exception as exc:
        print(f"[ledger] auto-anchor failed to start: {_scrub(exc)}")
