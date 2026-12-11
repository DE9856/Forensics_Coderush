"""Builds the JSON bundle behind GET /api/data from a dataset (dict of DataFrames from checks.load_data)."""
from checks import (BENFORD, CERT_PRICE_RANGE, CHECK_LABELS, KWH_PER_KG, MAX_YIELD, POINTS, SPEED_LIMIT_KMH,
                    benford_stats, find_rings, max_tonnes_per_month, run_all, unsupported_tonnes)


def short_reason(check, reason):
    if check == "logistics":
        return reason.split(". Worst")[0]
    if check == "circular":
        return reason.split(":")[0]
    return reason.split(" (")[0]


SPEED_BINS = [0, 20, 40, 60, 80, 160, 400, 1e9]   # km/h; the last three bins are impossible


def evidence(b, out):
    """Raw material for the per-check visuals: Benford digits, trip speeds, monthly outgoing certificates."""
    n, obs, _, chi2, p = benford_stats(b.tonnes) if len(b) else (0, [0] * 9, None, 0.0, 1.0)
    speeds = [int(((b.kmh >= lo) & (b.kmh < hi)).sum()) for lo, hi in zip(SPEED_BINS, SPEED_BINS[1:])]
    o = out.copy()
    o["m"] = o.date.dt.strftime("%Y-%m")
    rush = (o.date >= "2026-03-15") & (o.date <= "2026-03-31")
    months = [{"m": m, "t": float(g.tonnes.sum()), "rush": float(g[rush[g.index]].tonnes.sum())}
              for m, g in o.groupby("m")]
    return {"benford": {"n": int(n), "obs": [int(x) for x in obs], "exp": BENFORD, "chi2": float(chi2), "p": float(p)},
            "speed_bins": SPEED_BINS[:-1], "speeds": speeds, "out_months": months}


def build_bundle(d):
    """Everything the frontend shows, computed from the dataset d. Returns (bundle, ranking)."""
    ranking, bills, g = run_all(d)
    rec = d["recyclers"].set_index("recycler_id")
    certs = d["certificates"]
    t = d["transfers"]
    rings = find_rings(g)
    ring_nodes = sorted({n for c in rings for n in c})
    ring_edges = {(a, b) for c in rings for a, b in zip(c, c[1:] + c[:1])}
    unsup = unsupported_tonnes(d, bills, ranking)
    total_cert = float(certs.tonnes_claimed.sum())
    unsup_total = float(sum(unsup.values()))

    recyclers = []
    for i, r in enumerate(ranking.itertuples(), 1):
        rid = r.recycler_id
        info = rec.loc[rid]
        c = certs[certs.recycler_id == rid]
        b = bills[bills.recycler_id == rid]
        out = t[t.from_id == rid]
        rush = out[(out.date >= "2026-03-15") & (out.date <= "2026-03-31")].tonnes.sum()
        worst = b.loc[b.kmh.idxmax()] if len(b) else None
        recyclers.append({
            "id": rid, "rank": i, "name": r.name, "state": r.state,
            "lat": float(info.lat), "lon": float(info.lon),
            "load_kw": int(info.sanctioned_load_kw), "capacity_tpa": int(info.registered_capacity_tpa),
            "limit_month": max_tonnes_per_month(info.sanctioned_load_kw),
            "score": float(r.risk_score), "band": r.band, "n_flags": int(r.n_flags),
            "sev": {k: float(getattr(r, "sev_" + k)) for k in POINTS},
            "reasons": [{"check": k, "label": CHECK_LABELS[k], "text": txt, "short": short_reason(k, txt)}
                        for k, txt in r.reasons],
            "months": [{"m": m.month, "t": float(m.tonnes_claimed)} for m in c.itertuples()],
            "t_out": float(c.tonnes_claimed.sum()), "t_in": float(b.tonnes.sum()), "n_bills": int(len(b)),
            "n_impossible": int(b.impossible.sum()),
            "worst_trip": None if worst is None else {
                "city": worst.origin_city, "km": float(worst.km), "hours": float(worst.hours), "kmh": float(worst.kmh)},
            "out_total": float(out.tonnes.sum()), "out_rush": float(rush),
            "out_to_recyclers": float(out[out.to_id.str.startswith("R")].tonnes.sum()),
            "unsupported_t": float(unsup.get(rid, 0.0)),
            "evidence": evidence(b, out),
        })

    routes = []
    bad = bills[bills.impossible]
    for (rid, city), grp in bad.groupby(["recycler_id", "origin_city"]):
        w = grp.loc[grp.kmh.idxmax()]
        routes.append({"recycler": rid, "city": city, "olat": float(w.origin_lat), "olon": float(w.origin_lon),
                       "lat": float(w.lat), "lon": float(w.lon), "n": int(len(grp)), "km": float(w.km),
                       "hours": float(w.hours), "kmh": float(w.kmh), "bill": w.bill_id,
                       "dispatch": w.dispatch_time.isoformat(timespec="minutes"),
                       "arrival": w.arrival_time.isoformat(timespec="minutes")})
    routes.sort(key=lambda x: -x["kmh"])
    cities = (d["eway_bills"].groupby("origin_city")[["origin_lat", "origin_lon"]].first().reset_index()
              .rename(columns={"origin_city": "name", "origin_lat": "lat", "origin_lon": "lon"}).to_dict("records"))

    edges = [{"from": a, "to": b, "tonnes": float(e["tonnes"]),
              "count": int(((t.from_id == a) & (t.to_id == b)).sum()), "ring": (a, b) in ring_edges}
             for a, b, e in g.edges(data=True)]
    ring_transfers = [{"id": x.transfer_id, "date": x.date.date().isoformat(), "from": x.from_id, "to": x.to_id,
                       "tonnes": float(x.tonnes)}
                      for x in t[[(a, b) in ring_edges for a, b in zip(t.from_id, t.to_id)]].sort_values("date").itertuples()]
    dumps = t[t.from_id.isin(ring_nodes) & t.to_id.str.startswith("B") & (t.date >= "2026-03-25")]
    dump_list = [{"id": x.transfer_id, "date": x.date.date().isoformat(), "from": x.from_id, "to": x.to_id,
                  "tonnes": float(x.tonnes)} for x in dumps.sort_values("date").itertuples()]

    band = ranking.set_index("recycler_id")["band"]
    bt = t[t.to_id.str.startswith("B")]
    brands = []
    for b in d["brands"].itertuples():
        x = bt[bt.to_id == b.brand_id]
        src = x.groupby("from_id").tonnes.sum()
        risky = float(sum(v for k, v in src.items() if band[k] in ("CRITICAL", "HIGH")))
        q = d["qr_scans"][d["qr_scans"].brand_id == b.brand_id]
        brands.append({"id": b.brand_id, "name": b.name, "total": float(x.tonnes.sum()), "risky": risky,
                       "share": risky / float(x.tonnes.sum()) if len(x) else 0.0,
                       "sources": [{"id": k, "tonnes": float(v)} for k, v in src.sort_values(ascending=False).items()],
                       "qr_scanned": float(q.tonnes_scanned_back.sum()),
                       "qr_months": [{"m": m.month, "t": float(m.tonnes_scanned_back)} for m in q.itertuples()]})

    meter = {}
    for rid, grp in d["meter_readings"].groupby("recycler_id"):
        meter[rid] = {"claim_march": float(certs.query("recycler_id == @rid and month == '2026-03'").tonnes_claimed.iloc[0]),
                      "readings": [{"id": m.reading_id, "date": m.date, "kwh": float(m.kwh), "signature": m.signature}
                                   for m in grp.itertuples()]}

    lo, hi = (unsup_total * p / 1e5 for p in CERT_PRICE_RANGE)
    bundle = {
        "meta": {"period": "FY 2025–26", "period_long": "April 2025 – March 2026", "months": list(certs.month.unique()),
                 "simulated": True, "kwh_per_kg": KWH_PER_KG, "max_yield": MAX_YIELD, "speed_limit_kmh": SPEED_LIMIT_KMH,
                 "price_range": list(CERT_PRICE_RANGE)},
        "checks": [{"key": k, "label": CHECK_LABELS[k], "points": v} for k, v in POINTS.items()],
        "impact": {"recyclers": len(ranking), "flagged": int((ranking.risk_score >= 30).sum()),
                   "critical": int((ranking.band == "CRITICAL").sum()), "total_certified": total_cert,
                   "unsupported_t": unsup_total, "unsupported_share": unsup_total / total_cert,
                   "value_lakh": [lo, hi], "n_bills": int(len(bills)), "n_impossible": int(bills.impossible.sum()),
                   "n_transfers": int(len(t))},
        "recyclers": recyclers, "routes": routes, "cities": cities,
        "network": {"edges": edges, "rings": rings, "ring_transfers": ring_transfers, "dumps": dump_list},
        "brands": brands, "meter": meter,
    }
    return bundle, ranking
