"""Real QR scanning (owner: Balaji). See handoff/qr-scan.md.

A phone scans a pack's QR code; the scan is recorded against the brand and the
recovery ledger on the QR ground truth page updates live.

Our printed demo packs carry   EPR1|<serial>|<brand_id>|<material>|<grams>   e.g. EPR1|7A41-90C2|B05|MLP|200
Any other code (a real shop pack, usually a brand URL) is "unregistered" and "unserialised": the phone asks
which brand it belongs to and sends brand_id. Every unit of a product usually carries the same URL, so such a
code can't prove uniqueness and is never put in the permanent dedupe set: two packs of the same product are both
recorded. Only an accidental double submit (same code text from the same client within RESUBMIT_S) is refused.

Endpoints
    GET  /api/qr/check?code=...   parse a code and say whether it was already scanned (records nothing)
    POST /api/qr/scan             {code, brand_id?, kg?, aggregator?, lat?, lon?} -> records it, or 409 on a duplicate
    GET  /api/qr/scans            {scans, rejected, stats, seq}: newest first, for the dashboard to poll

The scan log is in memory only and is cleared by POST /api/reset, like every other live change.
"""
import datetime as dt
import itertools
import time

from hub import LOCK, STATE, copy_data, on, rebuild, route

PREFIX = "EPR1"
MATERIALS = {"MLP": "Multilayer plastic", "LAM": "Laminated film", "PET": "PET bottle", "HDPE": "HDPE",
             "LDPE": "LDPE film", "PP": "Polypropylene", "PS": "Polystyrene", "OTH": "Other plastic"}
MAX_KG = 5000.0          # one weighed bale, at most; anything bigger is a typo
RESUBMIT_S = 10          # an unserialised code resent by the same client within this window is a double tap
KEEP_REJECTED = 50

SCANS = []               # oldest first; served newest first
REJECTED = []            # duplicate attempts, so both screens can show them
SEEN = {}                # serial -> first scan record (serialised EPR1 packs only, kept until reset)
RECENT = {}              # (client, code) -> last scan record, for unserialised packs
_ids = itertools.count(1)
_seq = itertools.count(1)
_state = {"seq": 0}


def _now():
    return dt.datetime.now().isoformat(timespec="seconds")


def _brand_names():
    return dict(zip(STATE["d"]["brands"].brand_id, STATE["d"]["brands"].name))


def parse_code(code):
    """Return the pack described by a QR code's text. Raises ValueError on an empty or malformed EPR1 code."""
    code = (code or "").strip()
    if not code:
        raise ValueError("empty code")
    if len(code) > 2000:
        raise ValueError("code too long")
    if not code.upper().startswith(PREFIX + "|"):
        return {"registered": False, "serialised": False, "serial": None, "brand_id": None, "material": None,
                "grams": None, "code": code}
    parts = [p.strip() for p in code.split("|")]
    if len(parts) != 5:
        raise ValueError(f"an {PREFIX} code has 5 fields: {PREFIX}|serial|brand|material|grams")
    _, serial, brand, material, grams = parts
    if not serial:
        raise ValueError("EPR1 code has no serial")
    grams = float(grams)
    if not 0 < grams <= 100_000:
        raise ValueError(f"pack weight {grams} g is out of range")
    return {"registered": True, "serialised": True, "serial": serial.upper(), "brand_id": brand.upper(), "material": material.upper(),
            "grams": grams, "code": code}


def _brand_summary(bundle, brand_id):
    b = next(x for x in bundle["brands"] if x["id"] == brand_id)
    return {"id": b["id"], "name": b["name"], "qr_scanned": b["qr_scanned"], "total": b["total"],
            "ratio": b["qr_scanned"] / b["total"] if b["total"] else 0.0}


def _float_or_none(v, lo, hi, name):
    if v is None or v == "":
        return None
    v = float(v)
    if not lo <= v <= hi:
        raise ValueError(f"{name} {v} is out of range")
    return v


def _age_s(rec):
    return time.time() - rec["ts"]


def _recent_dup(client, code):
    """The same unserialised code from the same client within RESUBMIT_S seconds, or None."""
    rec = RECENT.get((client, code))
    return rec if rec is not None and _age_s(rec) < RESUBMIT_S else None


def _bump():
    _state["seq"] = next(_seq)


@route("GET", "/api/qr/check")
def check(req):
    pack = parse_code(req.query.get("code"))
    names = _brand_names()
    with LOCK:
        first = SEEN.get(pack["serial"]) if pack["serialised"] else _recent_dup(req.client, pack["code"])
    if pack["registered"] and pack["brand_id"] not in names:
        return 422, {"error": f"unknown brand {pack['brand_id']!r} in code", "pack": pack}
    return {"pack": pack, "brand_name": names.get(pack["brand_id"]), "duplicate": first is not None, "first": first,
            "serialised": pack["serialised"],
            "note": None if pack["serialised"] else "Unserialised pack: uniqueness can't be proven",
            "brands": [{"id": k, "name": v} for k, v in names.items()],
            "material_name": MATERIALS.get(pack["material"] or "", pack["material"])}


@route("POST", "/api/qr/scan")
def scan(req):
    body = req.body or {}
    if not isinstance(body, dict):
        raise ValueError("body must be a JSON object")
    pack = parse_code(body.get("code"))
    names = _brand_names()
    if pack["registered"]:
        brand = pack["brand_id"]          # the code wins over anything the phone sent
    else:
        brand = str(body.get("brand_id") or "").strip().upper()
        if not brand:
            return 422, {"error": "unregistered pack: which brand?", "needs_brand": True, "pack": pack,
                         "brands": [{"id": k, "name": v} for k, v in names.items()]}
    if brand not in names:
        return 422, {"error": f"unknown brand {brand!r}", "pack": pack}

    kg = _float_or_none(body.get("kg"), 0.001, MAX_KG, "kg")
    if kg is None:
        if not pack["grams"]:
            return 422, {"error": "kg is required for an unregistered pack", "pack": pack}
        kg = pack["grams"] / 1000
    lat = _float_or_none(body.get("lat"), -90, 90, "lat")
    lon = _float_or_none(body.get("lon"), -180, 180, "lon")
    aggregator = str(body.get("aggregator") or "").strip()[:40] or None

    with LOCK:                             # dedupe check and ledger update are one step
        if pack["serialised"]:
            first = SEEN.get(pack["serial"])
            err = "already scanned"
            msg = f"Serial {pack['serial']} was already scanned at {first['time'][11:]}." if first else ""
        else:
            first = _recent_dup(req.client, pack["code"])
            err = "double submit"
            ago = "just now" if first and _age_s(first) < 1 else f"{_age_s(first):.0f} s ago" if first else ""
            msg = (f"This phone sent the same pack {ago}. Wait {RESUBMIT_S} s to record "
                   "another pack of the same product." if first else "")
        if first is not None:
            REJECTED.append({"time": _now(), "kind": err, "serialised": pack["serialised"], "serial": pack["serial"],
                             "code": pack["code"], "brand_id": brand, "brand_name": names[brand],
                             "first": first, "client": req.client})
            del REJECTED[:-KEEP_REJECTED]
            _bump()
            return 409, {"error": err, "message": msg, "serialised": pack["serialised"], "first": first}

        d = copy_data()
        q = d["qr_scans"]
        month = q.month.max()              # the dataset's last month, 2026-03
        mask = (q.brand_id == brand) & (q.month == month)
        if not mask.any():
            raise RuntimeError(f"no {month} ledger row for {brand}")
        q.loc[mask, "tonnes_scanned_back"] += kg / 1000
        rec = {"id": next(_ids), "time": _now(), "ts": time.time(), "serial": pack["serial"], "code": pack["code"],
               "registered": pack["registered"], "serialised": pack["serialised"], "brand_id": brand, "brand_name": names[brand],
               "material": pack["material"], "material_name": MATERIALS.get(pack["material"] or "", pack["material"]),
               "grams": pack["grams"], "kg": kg, "lat": lat, "lon": lon, "aggregator": aggregator,
               "month": month, "client": req.client}
        bundle = rebuild(d, reason="qr", context={"source": "qr", "brand_id": brand, "serial": pack["serial"]})
        SCANS.append(rec)
        if pack["serialised"]:
            SEEN[pack["serial"]] = rec
        else:
            RECENT[(req.client, pack["code"])] = rec
        _bump()
    out = {"ok": True, "serialised": pack["serialised"], "scan": rec, "brand": _brand_summary(bundle, brand)}
    if not pack["serialised"]:
        out["note"] = "Unserialised pack: uniqueness can't be proven"
    return out


@route("GET", "/api/qr/scans")
def scans(req):
    today = dt.date.today().isoformat()
    with LOCK:
        log, rej = list(reversed(SCANS)), list(reversed(REJECTED))
        seq = _state["seq"]
    return {"seq": seq, "scans": log, "rejected": rej,
            "stats": {"count": len(log), "kg": sum(s["kg"] for s in log),
                      "count_today": sum(s["time"].startswith(today) for s in log),
                      "kg_today": sum(s["kg"] for s in log if s["time"].startswith(today)),
                      "unserialised": sum(not s["serialised"] for s in log), "duplicates": len(rej)}}


@on("rebuilt")
def _on_rebuilt(reason, context):
    if reason == "reset":
        with LOCK:
            SCANS.clear()
            REJECTED.clear()
            SEEN.clear()
            RECENT.clear()
            _bump()
