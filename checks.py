"""The 6 forensic checks + risk score (HANDOFF section 6).

Each check returns {recycler_id: (severity 0..1, reason or None)}.
Run `python checks.py` to print the ranking.
"""
import math
import os
from collections import Counter

import networkx as nx
import pandas as pd

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
KWH_PER_KG = 0.515
MAX_YIELD = 0.95
SPEED_LIMIT_KMH = 80
POINTS = {"physics": 60, "mass_balance": 50, "logistics": 40, "circular": 40, "benford": 15, "deadline": 10}
CHECK_LABELS = {
    "physics": "Physics (electricity limit)", "mass_balance": "Mass balance", "logistics": "Logistics (truck speed)",
    "circular": "Circular trading", "benford": "Benford's law", "deadline": "Deadline rush",
}
CERT_PRICE_RANGE = (870, 2500)  # Rs per tonne, Down To Earth


def load_data(path=DATA):
    d = {n: pd.read_csv(os.path.join(path, f"{n}.csv")) for n in
         ("recyclers", "certificates", "eway_bills", "transfers", "brands", "meter_readings", "qr_scans")}
    d["eway_bills"]["dispatch_time"] = pd.to_datetime(d["eway_bills"]["dispatch_time"])
    d["eway_bills"]["arrival_time"] = pd.to_datetime(d["eway_bills"]["arrival_time"])
    d["transfers"]["date"] = pd.to_datetime(d["transfers"]["date"])
    return d


def clamp(x, lo=0.0, hi=1.0):
    return max(lo, min(hi, x))


def haversine_km(lat1, lon1, lat2, lon2):
    lat1, lon1, lat2, lon2 = map(math.radians, (lat1, lon1, lat2, lon2))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))


def max_tonnes_per_month(kw, hours=720):
    return kw * hours / (KWH_PER_KG * 1000)


# ---------------------------------------------------------------- 6.1 physics
def check_physics(d):
    out = {}
    for r in d["recyclers"].itertuples():
        mx = max_tonnes_per_month(r.sanctioned_load_kw)
        c = d["certificates"][d["certificates"].recycler_id == r.recycler_id]
        worst = c.tonnes_claimed.max()
        ratio = worst / mx
        n_bad = int((c.tonnes_claimed > mx).sum())
        sev = clamp(ratio - 1)
        reason = None
        if sev > 0:
            reason = (f"Claimed up to {worst:.0f} t/month, but a {r.sanctioned_load_kw} kW connection can process at most "
                      f"{mx:.0f} t/month ({ratio:.1f}x the limit, {n_bad}/{len(c)} months impossible)")
        out[r.recycler_id] = (sev, reason)
    return out


# ----------------------------------------------------------- 6.2 mass balance
def add_bill_speeds(d):
    b = d["eway_bills"].merge(d["recyclers"][["recycler_id", "lat", "lon"]], on="recycler_id")
    b["km"] = [haversine_km(*x) for x in zip(b.origin_lat, b.origin_lon, b.lat, b.lon)]
    b["hours"] = (b.arrival_time - b.dispatch_time).dt.total_seconds() / 3600
    b["kmh"] = b.km / b.hours
    b["impossible"] = b.kmh > SPEED_LIMIT_KMH
    return b


def check_mass_balance(d):
    out = {}
    for r in d["recyclers"].itertuples():
        t_in = d["eway_bills"].loc[d["eway_bills"].recycler_id == r.recycler_id, "tonnes"].sum()
        t_out = d["certificates"].loc[d["certificates"].recycler_id == r.recycler_id, "tonnes_claimed"].sum()
        allowed = t_in * MAX_YIELD
        ratio = t_out / allowed if allowed else float("inf")
        sev = clamp(ratio - 1)
        reason = None
        if sev > 0:
            reason = (f"Certified {t_out:,.0f} t of output, but trucks brought in only {t_in:,.0f} t of waste "
                      f"(max {allowed:,.0f} t possible at {MAX_YIELD:.0%} yield; {ratio:.1f}x over)")
        out[r.recycler_id] = (sev, reason)
    return out


# -------------------------------------------------------------- 6.3 logistics
def check_logistics(d, bills=None):
    bills = add_bill_speeds(d) if bills is None else bills
    out = {}
    for rid, g in bills.groupby("recycler_id"):
        share = g.impossible.mean()
        sev = min(1.0, 2 * share)
        reason = None
        if g.impossible.any():
            w = g.loc[g.kmh.idxmax()]
            reason = (f"{int(g.impossible.sum())}/{len(g)} trucks ({share:.0%}) arrived impossibly fast. Worst: "
                      f"{w.origin_city} → plant, {w.km:.0f} km in {w.hours:.1f} h = {w.kmh:.0f} km/h")
        out[rid] = (sev, reason)
    return out


# ---------------------------------------------------------------- 6.4 benford
BENFORD = [math.log10(1 + 1 / dgt) for dgt in range(1, 10)]


def first_digit(x):
    s = f"{abs(x):.10e}"
    return int(s[0])


def chi2_pvalue_df8(x):
    h = x / 2
    return math.exp(-h) * (1 + h + h ** 2 / 2 + h ** 3 / 6)


def benford_stats(values):
    digits = Counter(first_digit(v) for v in values if v)
    n = sum(digits.values())
    observed = [digits.get(k, 0) for k in range(1, 10)]
    expected = [p * n for p in BENFORD]
    chi2 = sum((o - e) ** 2 / e for o, e in zip(observed, expected))
    return n, observed, expected, chi2, chi2_pvalue_df8(chi2)


def check_benford(d):
    out = {}
    for rid, g in d["eway_bills"].groupby("recycler_id"):
        n, obs, exp, chi2, p = benford_stats(g.tonnes)
        if n < 50 or p >= 0.001:
            out[rid] = (0.0, None)
            continue
        sev = 1.0 if p < 1e-6 else 0.5
        out[rid] = (sev, f"Truck weights don't follow Benford's law (χ² = {chi2:.0f}, p = {p:.1e}, n = {n}). "
                         f"Leading digit 1 appears {obs[0] / n:.0%} vs 30% expected: possible invented numbers "
                         f"(statistical warning, not proof)")
    return out


# --------------------------------------------------------------- 6.5 circular
def transfer_graph(d):
    g = nx.DiGraph()
    for t in d["transfers"].itertuples():
        if g.has_edge(t.from_id, t.to_id):
            g[t.from_id][t.to_id]["tonnes"] += t.tonnes
        else:
            g.add_edge(t.from_id, t.to_id, tonnes=t.tonnes)
    return g


def find_rings(g):
    rings = []
    for c in nx.simple_cycles(g, length_bound=5):
        i = c.index(min(c))
        rings.append(c[i:] + c[:i])  # start each ring at its lowest id, e.g. R12 -> R13 -> R14
    return rings


def check_circular(d, g=None):
    g = transfer_graph(d) if g is None else g
    out = {rid: (0.0, None) for rid in d["recyclers"].recycler_id}
    for cyc in find_rings(g):
        edges = list(zip(cyc, cyc[1:] + cyc[:1]))
        circulated = sum(g[a][b]["tonnes"] for a, b in edges)
        path = " → ".join(cyc + cyc[:1])
        for rid in cyc:
            if rid in out:
                out[rid] = (1.0, f"Part of a certificate ring {path}: {circulated:,.0f} t passed around in a circle "
                                 f"(same pattern as GST circular trading)")
    return out


# --------------------------------------------------------------- 6.6 deadline
def check_deadline(d):
    out = {}
    t = d["transfers"]
    for rid in d["recyclers"].recycler_id:
        o = t[t.from_id == rid]
        total = o.tonnes.sum()
        rush = o[(o.date >= "2026-03-15") & (o.date <= "2026-03-31")].tonnes.sum()
        share = rush / total if total else 0
        sev = clamp((share - 0.20) / 0.40)
        reason = None
        if sev > 0:
            reason = f"{share:.0%} of all certificates it passed on were moved in the last 2 weeks of the financial year (15–31 March)"
        out[rid] = (sev, reason)
    return out


# ------------------------------------------------------------- 6.7 risk score
def band(score):
    if score >= 60:
        return "CRITICAL"
    if score >= 30:
        return "HIGH"
    if score >= 10:
        return "WATCH"
    return "LOW"


def run_all(d):
    bills = add_bill_speeds(d)
    g = transfer_graph(d)
    results = {
        "physics": check_physics(d),
        "mass_balance": check_mass_balance(d),
        "logistics": check_logistics(d, bills),
        "circular": check_circular(d, g),
        "benford": check_benford(d),
        "deadline": check_deadline(d),
    }
    rows = []
    for r in d["recyclers"].itertuples():
        sev = {k: results[k].get(r.recycler_id, (0.0, None))[0] for k in POINTS}
        reasons = [(k, results[k][r.recycler_id][1]) for k in POINTS
                   if r.recycler_id in results[k] and results[k][r.recycler_id][1]]
        score = min(100.0, sum(POINTS[k] * sev[k] for k in POINTS))
        rows.append(dict(recycler_id=r.recycler_id, name=r.name, state=r.state, risk_score=round(score, 1),
                         band=band(score), n_flags=len(reasons), reasons=reasons,
                         **{f"sev_{k}": round(v, 3) for k, v in sev.items()}))
    ranking = pd.DataFrame(rows).sort_values("risk_score", ascending=False).reset_index(drop=True)
    return ranking, bills, g


# ------------------------------------------------------------- impact counter
def unsupported_tonnes(d, bills, ranking):
    """Tonnes certified by flagged recyclers (score >= 30) that physics or mass balance can't support.
    For mass balance, only trucks with a possible travel time count as real input."""
    flagged = set(ranking.loc[ranking.risk_score >= 30, "recycler_id"])
    rec = d["recyclers"].set_index("recycler_id")
    out = {}
    for rid in flagged:
        c = d["certificates"][d["certificates"].recycler_id == rid].tonnes_claimed
        mx = max_tonnes_per_month(rec.loc[rid, "sanctioned_load_kw"])
        phys_excess = (c - mx).clip(lower=0).sum()
        real_in = bills[(bills.recycler_id == rid) & ~bills.impossible].tonnes.sum()
        mass_excess = max(0.0, c.sum() - real_in * MAX_YIELD)
        out[rid] = max(phys_excess, mass_excess)
    return out


# ---------------------------------------------------------------- audit notice
CHECK_ACTIONS = {
    "physics": "Inspect the electricity meter and the last 12 months of power bills; compare against certified output.",
    "mass_balance": "Reconcile weighbridge records and inward stock registers against e-way bills and certified output.",
    "logistics": "Verify the flagged e-way bills with transporters and toll/FASTag records for the vehicles listed.",
    "circular": "Request the counterparty contracts and payments for all recycler-to-recycler certificate transfers.",
    "benford": "Sample flagged truck weights against original weighbridge slips.",
    "deadline": "Review all certificate transfers dated 15–31 March and the matching invoices.",
}


def audit_notice(rid, d, ranking):
    r = d["recyclers"].set_index("recycler_id").loc[rid]
    row = ranking.set_index("recycler_id").loc[rid]
    lines = [
        "# DRAFT AUDIT NOTICE — generated from SIMULATED demo data",
        "",
        f"**Recycler:** {rid} — {r['name']} ({r['state']})  ",
        f"**Sanctioned load:** {r['sanctioned_load_kw']} kW  ",
        f"**Registered capacity:** {r['registered_capacity_tpa']:,} t/yr  ",
        f"**Risk score:** {row.risk_score:.0f}/100 ({row.band})",
        "",
        "## Findings",
    ]
    if not row.reasons:
        lines.append("No red flags found. No audit recommended.")
    for i, (k, reason) in enumerate(row.reasons, 1):
        lines.append(f"{i}. **{CHECK_LABELS[k]}:** {reason}")
    if row.reasons:
        lines += ["", "## Recommended on-site checks"]
        for i, (k, _) in enumerate(row.reasons, 1):
            lines.append(f"{i}. {CHECK_ACTIONS[k]}")
        lines += ["", "Pending the audit, consider suspending certificate generation for this recycler on the EPR portal."]
    lines += ["", "---", "_Generated by EPR-Forensics. Evidence is statistical and physical; findings require on-site verification._"]
    return "\n".join(lines)


if __name__ == "__main__":
    d = load_data()
    ranking, bills, g = run_all(d)
    pd.set_option("display.width", 200)
    print(ranking[["recycler_id", "name", "risk_score", "band", "n_flags"]].to_string(index=False))
    print()
    for row in ranking.itertuples():
        for k, reason in row.reasons:
            print(f"{row.recycler_id} [{k}] {reason}")
