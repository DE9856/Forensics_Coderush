"""Judge-becomes-fraudster (owner: Aravindh). See handoff/judge-mode.md.

A judge invents a recycler (power load, monthly claims, truck trips, certificate sales);
it is added to the live dataset and the six checks in checks.py score it live.

    POST   /api/recycler          body: see FIELDS below; returns the new recycler's bundle entry
    DELETE /api/recycler?id=R16   removes a judge-made recycler (R01-R15 are refused)

Nothing here scores anything: we only generate rows in the same format as data/*.csv
and let hub.rebuild() run the real checks.
"""
import json
import math
import os
import random
import zlib

import pandas as pd

from hub import LOCK, STATE, copy_data, rebuild, route

CITY_STATE = {"Ahmedabad": "Gujarat", "Bengaluru": "Karnataka", "Chennai": "Tamil Nadu", "Hubballi": "Karnataka",
              "Hyderabad": "Telangana", "Mumbai": "Maharashtra", "Mysuru": "Karnataka", "Pune": "Maharashtra",
              "Surat": "Gujarat"}
RUSH_START, RUSH_END = pd.Timestamp("2026-03-15"), pd.Timestamp("2026-03-31")
MAX_JUDGE_RECYCLERS = 10
_ORIGINAL_IDS = set(pd.read_csv(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                                             "data", "recyclers.csv")).recycler_id)  # read-only


class BadInput(Exception):
    pass


# ------------------------------------------------------------------ input checks
def _num(body, key, label, lo, hi, default=None, integer=False):
    v = body.get(key, default)
    if v is None or v == "":
        raise BadInput(f"{label} is missing.")
    if isinstance(v, bool):
        raise BadInput(f"{label} must be a number.")
    try:
        v = float(v)
    except (TypeError, ValueError):
        raise BadInput(f"{label} must be a number, not {v!r}.")
    if not math.isfinite(v):
        raise BadInput(f"{label} must be a finite number.")
    if v < lo or v > hi:
        raise BadInput(f"{label} must be between {lo:g} and {hi:g} (got {v:g}).")
    if integer and v != int(v):
        raise BadInput(f"{label} must be a whole number (got {v:g}).")
    return int(v) if integer else v


def _city(body, key, label, cities):
    v = body.get(key)
    if not v or not isinstance(v, str):
        raise BadInput(f"{label} is missing. Choose one of: {', '.join(sorted(cities))}.")
    match = {c.lower(): c for c in cities}.get(v.strip().lower())
    if not match:
        raise BadInput(f"Unknown city {v!r} for {label.lower()}. Choose one of: {', '.join(sorted(cities))}.")
    return match


def parse(body, d):
    """Validate the request body and return a clean spec. Raises BadInput with a readable message."""
    if not isinstance(body, dict):
        raise BadInput("Send the recycler as a JSON object.")
    cities = {r.origin_city: (float(r.origin_lat), float(r.origin_lon))
              for r in d["eway_bills"].drop_duplicates("origin_city").itertuples()}
    months = sorted(d["certificates"].month.unique())

    name = body.get("name")
    if not isinstance(name, str) or not name.strip():
        raise BadInput("Name is missing: give the recycler a name.")
    name = " ".join(name.split())
    if len(name) > 60:
        raise BadInput("Name is too long (60 characters at most).")

    spec = {"name": name, "city": _city(body, "city", "Plant city", cities)}
    spec["state"] = CITY_STATE.get(spec["city"], "Unknown")
    spec["kw"] = _num(body, "sanctioned_load_kw", "Electricity connection (kW)", 1, 10000, integer=True)

    claims = body.get("claims")
    if claims is not None:
        if not isinstance(claims, dict):
            raise BadInput("claims must map each month (2025-04 … 2026-03) to tonnes.")
        missing = [m for m in months if m not in claims]
        if missing:
            raise BadInput(f"claims is missing months: {', '.join(missing)}.")
        extra = sorted(set(claims) - set(months))
        if extra:
            raise BadInput(f"claims has months outside FY 2025–26: {', '.join(extra)}.")
        spec["claims"] = {m: _num(claims, m, f"Certificates claimed in {m} (tonnes)", 0, 100000) for m in months}
    else:
        t = _num(body, "monthly_claim_t", "Certificates claimed per month (tonnes)", 0, 100000)
        spec["claims"] = {m: t for m in months}

    spec["trucks"] = _num(body, "trucks_per_month", "Truck trips per month", 0, 200, integer=True)
    spec["avg_t"] = _num(body, "avg_truck_t", "Average load per truck (tonnes)", 0.5, 100, default=20)
    spec["origin"] = _city(body, "truck_origin", "Truck origin city", cities) if spec["trucks"] else None
    spec["hours"] = _num(body, "truck_hours", "Hours on the road per truck trip", 0.1, 200, default=8) if spec["trucks"] else 0
    spec["invented"] = bool(body.get("invented_weights", False))
    spec["rush"] = _num(body, "march_rush", "Share of sales in 15–31 March", 0, 1, default=0)

    sell = body.get("sell_to", [])
    if not isinstance(sell, list):
        raise BadInput("sell_to must be a list like [{\"to\": \"B05\", \"share\": 1.0}].")
    brands = set(d["brands"].brand_id)
    recyclers = set(d["recyclers"].recycler_id)
    spec["sell"] = []
    for i, s in enumerate(sell, 1):
        if not isinstance(s, dict):
            raise BadInput(f"Buyer {i} must look like {{\"to\": \"B05\", \"share\": 0.5}}.")
        to = str(s.get("to", "")).strip().upper()
        if to not in brands and to not in recyclers:
            raise BadInput(f"Unknown buyer {s.get('to')!r}: use a brand B01–B06 or an existing recycler such as R12.")
        share = _num(s, "share", f"Share sold to {to}", 0, 1)
        if share > 0:
            spec["sell"].append((to, share))
    if len({to for to, _ in spec["sell"]}) != len(spec["sell"]):
        raise BadInput("Each buyer may appear only once in the sales list.")
    total = sum(sh for _, sh in spec["sell"])
    if spec["sell"] and abs(total - 1) > 0.011:
        raise BadInput(f"Sales shares must add up to 100% (they add up to {total:.0%}).")
    if spec["sell"] and total:
        spec["sell"] = [(to, sh / total) for to, sh in spec["sell"]]

    email = body.get("notify_email")
    if email not in (None, ""):
        if not isinstance(email, str) or "@" not in email or len(email) > 200 or any(c.isspace() for c in email.strip()):
            raise BadInput(f"{email!r} doesn't look like an email address.")
        email = email.strip()
    spec["email"] = email or None
    spec["_cities"] = cities
    spec["_months"] = months
    return spec


# ------------------------------------------------------------------ row generation
def _next(series, prefix, width):
    nums = series.str.slice(len(prefix)).astype(int)
    return (int(nums.max()) if len(nums) else 0) + 1


def _weights(rng, n, avg, invented):
    """Truck weights in tonnes. Natural weights are log-uniform over two decades (they follow Benford's law,
    like real data); invented ones cluster within ±20 % of the average (they don't)."""
    if not n:
        return []
    if invented:
        w = [rng.uniform(0.8, 1.2) for _ in range(n)]
    else:
        w = [10 ** (2 * (i + rng.random()) / n) for i in range(n)]   # stratified, so every run passes Benford
    scale = avg * n / sum(w)
    w = [max(0.1, round(x * scale, 1)) for x in w]
    rng.shuffle(w)
    return w


def build_rows(spec, d):
    seed = zlib.crc32(json.dumps({k: v for k, v in spec.items() if not k.startswith("_")},
                                 sort_keys=True, default=str).encode())
    rng = random.Random(seed)
    rid = f"R{_next(d['recyclers'].recycler_id, 'R', 2):02d}"
    clat, clon = spec["_cities"][spec["city"]]
    lat, lon = round(clat + rng.uniform(-0.12, 0.12), 2), round(clon + rng.uniform(-0.12, 0.12), 2)
    limit = spec["kw"] * 720 / 515

    rec = pd.DataFrame([{"recycler_id": rid, "name": spec["name"], "state": spec["state"], "lat": lat, "lon": lon,
                         "sanctioned_load_kw": spec["kw"], "registered_capacity_tpa": int(limit * 12 * 0.8)}])
    cert = pd.DataFrame([{"recycler_id": rid, "month": m, "tonnes_claimed": round(spec["claims"][m], 1)}
                         for m in spec["_months"]])

    # e-way bills: trucks spread over each month; arrival = dispatch + the stated hours (or a little slower)
    bills = []
    n_bill = _next(d["eway_bills"].bill_id, "EWB", 5)
    weights = _weights(rng, spec["trucks"] * 12, spec["avg_t"], spec["invented"])
    olat, olon = spec["_cities"][spec["origin"]] if spec["origin"] else (None, None)
    for mi, m in enumerate(spec["_months"]):
        start = pd.Timestamp(m + "-01")
        days = start.days_in_month
        for k in range(spec["trucks"]):
            dispatch = start + pd.Timedelta(minutes=int(((k + rng.random()) / spec["trucks"]) * (days - 1) * 1440))
            hours = spec["hours"] * rng.uniform(1.0, 1.15)
            bills.append({"bill_id": f"EWB{n_bill:05d}", "recycler_id": rid, "origin_city": spec["origin"],
                          "origin_lat": olat, "origin_lon": olon, "tonnes": weights[mi * spec["trucks"] + k],
                          "dispatch_time": dispatch.floor("min"),
                          "arrival_time": (dispatch + pd.Timedelta(hours=hours)).floor("min")})
            n_bill += 1

    # transfers: everything certified is sold; `rush` of it in 15–31 March, the rest early in each month.
    # Selling to a recycler creates the matching transfer back, which is what makes a certificate ring.
    trans = []
    n_t = _next(d["transfers"].transfer_id, "T", 5)
    total = sum(spec["claims"].values())

    def add(frm, to, t, date):
        nonlocal n_t
        if t > 0:
            trans.append({"transfer_id": f"T{n_t:05d}", "from_id": frm, "to_id": to, "tonnes": round(t, 1), "date": date})
            n_t += 1

    t = d["transfers"]
    for to, share in spec["sell"]:
        normal = total * (1 - spec["rush"]) * share / 12
        for m in spec["_months"]:
            add(rid, to, normal, pd.Timestamp(m + "-05" if m.endswith("-03") else m + "-10"))
        add(rid, to, total * spec["rush"] * share, pd.Timestamp("2026-03-25"))
        if to.startswith("R"):
            # The return leg keeps the partner's own share of 15–31 March sales unchanged,
            # so its deadline score (and the pitch numbers) don't move.
            out = t[t.from_id == to]
            f = out[(out.date >= RUSH_START) & (out.date <= RUSH_END)].tonnes.sum() / out.tonnes.sum() if len(out) else 0
            back = total * share * 0.97
            for m in spec["_months"]:
                add(to, rid, back * (1 - f) / 12, pd.Timestamp(m + "-08" if m.endswith("-03") else m + "-13"))
            add(to, rid, back * f, pd.Timestamp("2026-03-28"))

    return rid, {"recyclers": rec, "certificates": cert, "eway_bills": pd.DataFrame(bills, columns=d["eway_bills"].columns),
                 "transfers": pd.DataFrame(trans, columns=d["transfers"].columns)}


def _append(d, new):
    for k, df in new.items():
        if len(df):
            df = df.astype({c: d[k][c].dtype for c in df.columns if c in d[k] and len(d[k])}, errors="ignore")
            d[k] = pd.concat([d[k], df], ignore_index=True)


def _entry(rid):
    return next(r for r in STATE["bundle"]["recyclers"] if r["id"] == rid)


# ------------------------------------------------------------------ routes
@route("POST", "/api/recycler")
def add_recycler(req):
    with LOCK:
        d = copy_data()
        try:
            spec = parse(req.body, d)
        except BadInput as e:
            return 400, {"error": str(e)}
        judge_made = sorted(set(d["recyclers"].recycler_id) - _ORIGINAL_IDS)
        if len(judge_made) >= MAX_JUDGE_RECYCLERS:
            return 400, {"error": f"There are already {len(judge_made)} invented recyclers. Remove one or reset the demo first."}
        rid, new = build_rows(spec, d)
        _append(d, new)
        rebuild(d, reason="judge", context={"notify_email": spec["email"], "source": "judge", "recycler_id": rid})
        entry = _entry(rid)
        return {"ok": True, "recycler": entry, "total": len(STATE["bundle"]["recyclers"]),
                "rows": {k: len(v) for k, v in new.items()}}


@route("DELETE", "/api/recycler")
def delete_recycler(req):
    rid = (req.query.get("id") or "").strip().upper()
    if not rid:
        return 400, {"error": "Say which recycler to remove: /api/recycler?id=R16."}
    if rid in _ORIGINAL_IDS:
        return 400, {"error": f"{rid} is part of the original dataset and can't be removed. Use reset instead."}
    with LOCK:
        d = copy_data()
        if rid not in set(d["recyclers"].recycler_id):
            return 404, {"error": f"There is no recycler {rid}."}
        d["recyclers"] = d["recyclers"][d["recyclers"].recycler_id != rid].reset_index(drop=True)
        d["certificates"] = d["certificates"][d["certificates"].recycler_id != rid].reset_index(drop=True)
        d["eway_bills"] = d["eway_bills"][d["eway_bills"].recycler_id != rid].reset_index(drop=True)
        t = d["transfers"]
        d["transfers"] = t[(t.from_id != rid) & (t.to_id != rid)].reset_index(drop=True)
        rebuild(d, reason="judge_delete", context={"source": "judge", "recycler_id": rid})
        return {"ok": True, "removed": rid, "total": len(STATE["bundle"]["recyclers"])}
