"""Generate the SIMULATED demo dataset for EPR-Forensics.

Most recyclers are honest. Seven have planted fraud patterns modelled on
documented real fraud methods (see HANDOFF section 5.3). All names are fictional.

Usage: python generate_data.py [seed]
"""
import calendar
import csv
import math
import os
import random
import sys
from datetime import date, datetime, timedelta

from meter import sign_reading

SEED = int(sys.argv[1]) if len(sys.argv) > 1 else 42
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
KWH_PER_KG = 0.515  # lowest lab value for extrusion: generous to the recycler

MONTHS = [f"2025-{m:02d}" for m in range(4, 13)] + [f"2026-{m:02d}" for m in range(1, 4)]

CITIES = {
    "Bengaluru": (12.97, 77.59), "Mysuru": (12.30, 76.64), "Hubballi": (15.36, 75.12),
    "Pune": (18.52, 73.86), "Mumbai": (19.08, 72.88), "Ahmedabad": (23.02, 72.57),
    "Surat": (21.17, 72.83), "Hyderabad": (17.39, 78.49), "Chennai": (13.08, 80.27),
}

# id, name, state, lat, lon, sanctioned_load_kw   (all names fictional)
RECYCLERS = [
    ("R01", "Vantura Polymers", "Karnataka", 13.02, 77.52, 300),
    ("R02", "Rekhana Regrind", "Maharashtra", 18.63, 73.80, 250),
    ("R03", "Shree Numbers Plast", "Maharashtra", 19.20, 73.10, 220),
    ("R04", "Pelletora Works", "Telangana", 17.50, 78.40, 350),
    ("R05", "Paper Tiger Recyclers", "Tamil Nadu", 12.95, 80.10, 400),
    ("R06", "Circlix Plastics", "Gujarat", 23.10, 72.60, 280),
    ("R07", "MegaClaim Industries", "Gujarat", 21.20, 72.85, 100),
    ("R08", "Ambrosa Polymers", "Karnataka", 15.35, 75.15, 180),
    ("R09", "Ghost Fleet Recycling", "Karnataka", 12.85, 77.65, 260),
    ("R10", "Trivani Regen", "Tamil Nadu", 13.10, 80.20, 320),
    ("R11", "Kelora Plastics", "Karnataka", 12.32, 76.60, 160),
    ("R12", "Loop Traders A", "Maharashtra", 19.05, 72.95, 240),
    ("R13", "Loop Traders B", "Gujarat", 21.15, 72.80, 220),
    ("R14", "Loop Traders C", "Telangana", 17.40, 78.55, 260),
    ("R15", "Nuvexa Recyclers", "Maharashtra", 18.55, 73.90, 200),
]

BRANDS = [
    ("B01", "Zentro Beverages"), ("B02", "Lumivale Care"), ("B03", "Crunchora Snacks"),
    ("B04", "Aquaverde Water"), ("B05", "Spicenest Foods"), ("B06", "Washmint Home"),
]
LOOP = ["R12", "R13", "R14"]


def haversine_km(lat1, lon1, lat2, lon2):
    lat1, lon1, lat2, lon2 = map(math.radians, (lat1, lon1, lat2, lon2))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))


def max_tonnes_per_month(kw):
    return kw * 720 / (KWH_PER_KG * 1000)


def rand_day(rng, month, lo=1, hi=None):
    y, m = map(int, month.split("-"))
    hi = hi or calendar.monthrange(y, m)[1]
    return date(y, m, rng.randint(lo, hi))


def main():
    rng = random.Random(SEED)
    os.makedirs(OUT, exist_ok=True)
    rec = {r[0]: r for r in RECYCLERS}

    # ---- recyclers.csv ---------------------------------------------------
    rows = []
    for rid, name, state, lat, lon, kw in RECYCLERS:
        cap = round(max_tonnes_per_month(kw) * 12 * 0.8)
        rows.append(dict(recycler_id=rid, name=name, state=state, lat=lat, lon=lon,
                         sanctioned_load_kw=kw, registered_capacity_tpa=cap))
    write("recyclers.csv", rows)
    write("brands.csv", [dict(brand_id=b, name=n) for b, n in BRANDS])

    # ---- certificates.csv -----------------------------------------------
    claims = {}
    cert_rows = []
    for rid, *_, kw in RECYCLERS:
        mx = max_tonnes_per_month(kw)
        for month in MONTHS:
            if rid == "R07":
                t = mx * rng.uniform(3.5, 5.0)
            else:
                t = mx * rng.uniform(0.45, 0.85)
            t = round(t, 1)
            claims[(rid, month)] = t
            cert_rows.append(dict(recycler_id=rid, month=month, tonnes_claimed=t))
    write("certificates.csv", cert_rows)

    # ---- eway_bills.csv --------------------------------------------------
    bills = []
    for rid, name, state, lat, lon, kw in RECYCLERS:
        annual = sum(claims[(rid, m)] for m in MONTHS)
        target_in = annual / rng.uniform(0.80, 0.90)
        if rid == "R05":
            target_in = annual * 0.15
        dists = {c: haversine_km(lat, lon, *xy) for c, xy in CITIES.items()}
        near = sorted(dists, key=dists.get)[:4]
        far = [c for c in dists if dists[c] > 280]
        total = 0.0
        while total < target_in:
            if rid == "R03":
                w = float(rng.randint(15, 60))
            else:
                w = round(10 ** rng.uniform(0, 2), 1)
            month = rng.choice(MONTHS)
            d = rand_day(rng, month)
            dispatch = datetime(d.year, d.month, d.day, rng.randint(0, 23), rng.randint(0, 59))
            if rid == "R09" and rng.random() < 0.60:
                city = rng.choice(far)
                hours = rng.uniform(0.5, 2.0)
            else:
                city = rng.choice(near)
                road_km = dists[city] * 1.3
                hours = road_km / rng.uniform(25, 45) + rng.uniform(1, 4)
            arrival = dispatch + timedelta(hours=hours)
            clat, clon = CITIES[city]
            bills.append(dict(bill_id="", recycler_id=rid, origin_city=city, origin_lat=clat, origin_lon=clon,
                              tonnes=w, dispatch_time=dispatch.isoformat(timespec="minutes"),
                              arrival_time=arrival.isoformat(timespec="minutes")))
            total += w
    bills.sort(key=lambda b: b["dispatch_time"])
    for i, b in enumerate(bills, 1):
        b["bill_id"] = f"EWB{i:05d}"
    write("eway_bills.csv", bills)

    # ---- transfers.csv ---------------------------------------------------
    transfers = []
    brand_ids = [b for b, _ in BRANDS]
    for rid, *_ in RECYCLERS:
        for month in MONTHS:
            if rid in LOOP and month == "2026-03":
                continue  # handled below: ring + deadline dump
            transfers.append(dict(from_id=rid, to_id=rng.choice(brand_ids), tonnes=claims[(rid, month)],
                                  date=rand_day(rng, month).isoformat()))
    # circular trading: 8 rounds R12 -> R13 -> R14 -> R12 in the second half of March
    for _ in range(8):
        t = round(rng.uniform(200, 400), 1)
        d = rand_day(rng, "2026-03", 15, 24)
        for a, b in zip(LOOP, LOOP[1:] + LOOP[:1]):
            transfers.append(dict(from_id=a, to_id=b, tonnes=t, date=d.isoformat()))
    # deadline dump on brands, 25-31 March
    for rid in LOOP:
        for _ in range(rng.randint(3, 4)):
            transfers.append(dict(from_id=rid, to_id=rng.choice(brand_ids), tonnes=round(rng.uniform(300, 600), 1),
                                  date=rand_day(rng, "2026-03", 25, 31).isoformat()))
    transfers.sort(key=lambda t: t["date"])
    transfers = [dict(transfer_id=f"T{i:05d}", **t) for i, t in enumerate(transfers, 1)]
    write("transfers.csv", transfers)

    # ---- meter_readings.csv (simulated signed smart meter, March 2026) ----
    meter = []
    for rid in ("R01", "R07"):
        kw = rec[rid][5]
        claim = claims[(rid, "2026-03")]
        for day in range(1, 32):
            d = date(2026, 3, day).isoformat()
            if rid == "R07":
                kwh = kw * 24 * rng.uniform(0.70, 0.90)  # running flat out, still nowhere near the claim
            else:
                kwh = min(kw * 24 * 0.95, claim * 1000 * rng.uniform(0.55, 0.60) / 31)
            kwh = round(kwh, 1)
            meter.append(dict(reading_id="", recycler_id=rid, date=d, kwh=kwh,
                              signature=sign_reading(rid, d, kwh)))
    for i, m in enumerate(meter, 1):
        m["reading_id"] = f"M{i:04d}"
    write("meter_readings.csv", meter)

    # ---- qr_scans.csv (MOCKUP) -------------------------------------------
    brand_total = {b: 0.0 for b in brand_ids}
    for t in transfers:
        if t["to_id"] in brand_total:
            brand_total[t["to_id"]] += t["tonnes"]
    qr = []
    for b in brand_ids:
        for month in MONTHS:
            qr.append(dict(brand_id=b, month=month,
                           tonnes_scanned_back=round(brand_total[b] / 12 * rng.uniform(0.06, 0.18), 1)))
    write("qr_scans.csv", qr)

    print(f"seed={SEED}: {len(RECYCLERS)} recyclers, {len(cert_rows)} claims, {len(bills)} e-way bills, "
          f"{len(transfers)} transfers, {len(meter)} meter readings -> {OUT}")


def write(name, rows):
    with open(os.path.join(OUT, name), "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)


if __name__ == "__main__":
    main()
