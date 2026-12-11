"""Real QR scanning (owner: Balaji). Brief: git show b18f64e:handoff/qr-scan.md

A phone scans a pack's QR code; the scan is recorded against the brand and the
recovery ledger on the QR ground truth page updates live.

Our printed demo packs carry   EPR1|<serial>|<brand_id>|<material>|<grams>   e.g. EPR1|7A41-90C2|B05|MLP|5
where <grams> is the weight of the plastic packaging itself (what the recovery ledger counts), not of the product.
Any other code (a real shop pack, usually a brand URL) is "unregistered" and "unserialised": the phone asks
which brand it belongs to and sends brand_id. Every unit of a product usually carries the same URL, so such a
code can't prove uniqueness and is never put in the permanent dedupe set: two packs of the same product are both
recorded. Only an accidental double submit (same code text from the same client within RESUBMIT_S) is refused.

Endpoints
    GET  /api/qr/check?code=...   parse a code and say whether it was already scanned (records nothing; with
                                  &attempt=1, as the phone sends it, a repeat serial is logged under rejected)
    POST /api/qr/scan             {code, brand_id?, kg?, aggregator?, lat?, lon?} -> records it, or 409 on a duplicate
    GET  /api/qr/scans            {scans, rejected, stats, seq}: newest first, for the dashboard to poll
    GET  /api/qr/sheet            printable A4 sheet of the DEMO_PACKS codes (?format=json for the list)
    GET  /api/qr/lan              the laptop's LAN IPv4 addresses + port, best first, for the dashboard's phone-link QR

The scan log is in memory only and is cleared by POST /api/reset, like every other live change.
"""
import datetime as dt
import html
import ipaddress
import itertools
import os
import re
import socket
import subprocess
import time

from hub import LOCK, STATE, copy_data, on, rebuild, route

PREFIX = "EPR1"
MATERIALS = {"MLP": "Multilayer plastic", "LAM": "Laminated film", "PET": "Polyester (PET)", "HDPE": "High-density PE",
             "LDPE": "LDPE film", "PP": "Polypropylene", "PS": "Polystyrene", "OTH": "Other plastic"}
MAX_KG = 5000.0          # one weighed bale, at most; anything bigger is a typo
RESUBMIT_S = 10          # an unserialised code resent by the same client within this window is a double tap
KEEP_REJECTED = 50

# Printed demo packs: fixed serials, so a printed sheet stays valid across restarts (a reset makes them scannable
# again). (brand_id, serial, material, grams of plastic packaging, product shown on the sheet only)
DEMO_PACKS = [
    ("B01", "3C7E-12A9", "PET", 24, "Lemon soda bottle, 500 ml"),
    ("B01", "3C7E-4B60", "PET", 38, "Cola bottle, 1.25 L"),
    ("B01", "3C7F-08D3", "LDPE", 18, "Shrink wrap, 6 cans"),
    ("B02", "5A12-C0E4", "HDPE", 42, "Shampoo bottle, 340 ml"),
    ("B02", "5A12-D71B", "LAM", 9, "Toothpaste tube, 150 g"),
    ("B02", "5A13-2F88", "PP", 27, "Face cream jar, 100 g"),
    ("B03", "8D04-6E21", "MLP", 6, "Potato chips pouch, 52 g"),
    ("B03", "8D04-93B7", "MLP", 14, "Nachos family pack, 150 g"),
    ("B03", "8D05-1AC0", "PP", 11, "Cookie tray, 200 g"),
    ("B04", "2B90-5D3F", "PET", 18, "Mineral water, 1 L"),
    ("B04", "2B90-A812", "PET", 32, "Mineral water, 2 L"),
    ("B04", "2B91-07E6", "PET", 650, "Water jar, 20 L"),
    ("B05", "7A41-90C2", "MLP", 5, "Masala pouch, 100 g"),
    ("B05", "7A41-90C9", "MLP", 8, "Masala pouch, 200 g"),
    ("B05", "3F08-11D4", "LAM", 4, "Tea sachet strip, 10 x 2 g"),
    ("B06", "6E27-4C15", "HDPE", 55, "Liquid detergent bottle, 1 L"),
    ("B06", "6E27-8B02", "LDPE", 12, "Detergent powder pouch, 1 kg"),
    ("B06", "6E28-03FA", "PP", 30, "Dishwash bar tub, 500 g"),
]


PRODUCTS = {s: p for _, s, _, _, p in DEMO_PACKS}   # serial -> product, for the phone's result card


def demo_code(brand, serial, material, grams):
    return f"{PREFIX}|{serial}|{brand}|{material}|{grams}"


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
                "grams": None, "product": None, "code": code}
    parts = [p.strip() for p in code.split("|")]
    if len(parts) != 5:
        raise ValueError(f"an {PREFIX} code has 5 fields: {PREFIX}|serial|brand|material|grams")
    _, serial, brand, material, grams = parts
    if not serial:
        raise ValueError("EPR1 code has no serial")
    grams = float(grams)
    if not 0 < grams <= 100_000:
        raise ValueError(f"pack weight {grams} g is out of range")
    serial = serial.upper()
    return {"registered": True, "serialised": True, "serial": serial, "brand_id": brand.upper(), "material": material.upper(),
            "grams": grams, "product": PRODUCTS.get(serial), "code": code}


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


def _reject(kind, pack, brand, brand_name, first, client):
    """Log a refused scan for the dashboard's Duplicates blocked feed. Call with LOCK held."""
    REJECTED.append({"time": _now(), "kind": kind, "serialised": pack["serialised"], "serial": pack["serial"],
                     "code": pack["code"], "brand_id": brand, "brand_name": brand_name, "first": first, "client": client})
    del REJECTED[:-KEEP_REJECTED]
    _bump()


def _bump():
    _state["seq"] = next(_seq)


@route("GET", "/api/qr/check")
def check(req):
    pack = parse_code(req.query.get("code"))
    names = _brand_names()
    if pack["registered"] and pack["brand_id"] not in names:
        return 422, {"error": f"unknown brand {pack['brand_id']!r} in code", "pack": pack}
    with LOCK:
        first = SEEN.get(pack["serial"]) if pack["serialised"] else _recent_dup(req.client, pack["code"])
        if first is not None and pack["serialised"] and req.query.get("attempt") == "1":
            # the phone stops at its red Duplicate card and never POSTs, so log the refused re-scan here,
            # or the laptop's "Duplicates blocked" feed would never see a phone duplicate
            _reject("already scanned", pack, pack["brand_id"], names[pack["brand_id"]], first, req.client)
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
            _reject(err, pack, brand, names[brand], first, req.client)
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
               "product": pack["product"], "material": pack["material"], "material_name": MATERIALS.get(pack["material"] or "", pack["material"]),
               "grams": pack["grams"], "kg": kg, "lat": lat, "lon": lon, "aggregator": aggregator,
               "month": month, "client": req.client}
        bundle = rebuild(d, reason="qr", context={"source": "qr", "brand_id": brand, "serial": pack["serial"],
                                                          "code": pack["code"], "material": pack["material"],
                                                          "grams": pack["grams"], "kg": kg})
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


@route("GET", "/api/qr/sheet")
def sheet(req):
    names = _brand_names()
    packs = [{"code": demo_code(b, s, m, g), "serial": s, "brand_id": b, "brand_name": names[b], "material": m,
              "material_name": MATERIALS[m], "grams": g, "product": p} for b, s, m, g, p in DEMO_PACKS]
    if req.query.get("format") == "json":
        return {"packs": packs}
    e = html.escape
    pages = []
    for i in range(0, len(packs), 9):    # 3 brands x 3 packs per A4 page
        cards = "".join(
            f'<figure class="qrl-card" data-code="{e(x["code"])}"><div class="qrl-card-qr" aria-label="QR code {e(x["code"])}"></div>'
            f'<figcaption><b>{e(x["brand_name"])}</b><span>{e(x["product"])}</span>'
            f'<span>{e(x["material"])} · {e(x["material_name"])} · {x["grams"]} g plastic</span>'
            f'<span class="qrl-card-serial">{e(x["serial"])} · {e(x["brand_id"])}</span></figcaption></figure>'
            for x in packs[i:i + 9])
        pages.append(f'<section class="qrl-sheet-page"><div class="qrl-sheet-grid">{cards}</div></section>')
    doc = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>EPR-Forensics · demo pack QR codes</title>
<link rel="stylesheet" href="/css/app.css"><link rel="stylesheet" href="/css/qr-live.css">
<style>@page {{ size: A4 portrait; margin: 10mm; }}</style>
<script src="/js/vendor/qrcode.js"></script>
</head><body class="qrl-sheet-body">
<header class="qrl-sheet-head qrl-noprint">
  <h1>Demo pack QR codes</h1>
  <p>{len(packs)} packs, 3 per brand, in our <code>{PREFIX}|serial|brand|material|grams</code> format. The serials are fixed,
  so this sheet stays valid after a server restart. Each code is accepted once; <b>Reset</b> in the app makes them scannable again.</p>
  <p>Print on <b>A4 at 100% scale</b> ("Actual size", not "Fit to page"), cut along the dashed lines, and stick the codes on packs.
  Only the codes print. Scan them with <a href="/scan.html">/scan.html</a> on a phone.</p>
  <p><button class="qrl-btn" onclick="window.print()">Print</button> <span id="qrl-sheet-status"></span></p>
</header>
<main class="qrl-sheet">{"".join(pages)}</main>
<script>
(function () {{
  var status = document.getElementById("qrl-sheet-status"), n = 0;
  if (typeof qrcode !== "function") {{ status.textContent = "Could not load /js/vendor/qrcode.js: codes not drawn."; return; }}
  document.querySelectorAll(".qrl-card").forEach(function (el) {{
    var q = qrcode(0, "Q");              // auto version, 25% error correction for creased packs
    q.addData(el.dataset.code, "Byte");
    q.make();
    el.querySelector(".qrl-card-qr").innerHTML = q.createSvgTag({{ cellSize: 1, margin: 4, scalable: true }});
    n++;
  }});
  status.textContent = n + " codes ready.";
}})();
</script>
</body></html>"""
    return 200, doc, "text/html; charset=utf-8"


# ------------------------------------------------------------------ phone link: which address can a phone reach?
_SKIP_NETS = [ipaddress.ip_network(n) for n in ("127.0.0.0/8", "169.254.0.0/16", "100.64.0.0/10", "0.0.0.0/8")]


def _usable(ip):
    try:
        a = ipaddress.IPv4Address(ip)
    except ValueError:
        return False
    return not any(a in n for n in _SKIP_NETS) and not a.is_multicast


def _windows_adapters():
    """{ip: adapter name} from `ipconfig` (English output). Best effort: {} if it fails."""
    if os.name != "nt":
        return {}
    try:
        out = subprocess.run(["ipconfig"], capture_output=True, text=True, timeout=4,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout
    except (OSError, subprocess.SubprocessError):
        return {}
    names, adapter = {}, None
    for line in out.splitlines():
        if line and not line[0].isspace() and line.rstrip().endswith(":"):
            adapter = re.sub(r"^.*? adapter ", "", line.rstrip()[:-1])
        elif adapter and "IPv4" in line:
            m = re.search(r"(\d+\.\d+\.\d+\.\d+)", line)
            if m:
                names[m.group(1)] = adapter
    return names


def _default_route_ip():
    """The address the OS would use for outside traffic (no packet is sent)."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sk:
        try:
            sk.connect(("192.0.2.1", 9))     # TEST-NET-1: never routed anywhere real
            return sk.getsockname()[0]
        except OSError:
            return None


def _listening_on(ip, port):
    """True when the server accepts connections on ip:port, i.e. it was started with --host 0.0.0.0 (or that ip)."""
    try:
        with socket.create_connection((ip, port), timeout=0.5):
            return True
    except OSError:
        return False


def lan_addresses(port):
    names = _windows_adapters()
    found = set(names)
    try:
        found |= {ai[4][0] for ai in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)}
    except OSError:
        pass
    default = _default_route_ip()
    if default:
        found.add(default)
    out = []
    for ip in found:
        if not _usable(ip):
            continue
        name = names.get(ip, "")
        wifi = bool(re.match(r"wi-?fi\b", name, re.I))
        wireless = wifi or "wireless" in name.lower() or "wlan" in name.lower()
        out.append({"ip": ip, "adapter": name or None, "wifi": wifi, "default_route": ip == default,
                    "reachable": _listening_on(ip, port), "url": f"http://{ip}:{port}/scan.html",
                    "_rank": (not wifi, ip != default, not wireless, ipaddress.IPv4Address(ip).is_private is False, ip)})
    out.sort(key=lambda x: x.pop("_rank"))
    return out


@route("GET", "/api/qr/lan")
def lan(req):
    host = req.headers.get("Host") or ""
    m = re.search(r":(\d+)$", host)
    port = int(m.group(1)) if m else 80
    addrs = lan_addresses(port)
    listening_all = any(a["reachable"] for a in addrs)
    return {"port": port, "addresses": addrs, "listening_all": listening_all,
            "note": None if listening_all or not addrs else
            "Start with python server.py --host 0.0.0.0 so phones can connect"}


@on("rebuilt")
def _on_rebuilt(reason, context):
    if reason == "reset":
        with LOCK:
            SCANS.clear()
            REJECTED.clear()
            SEEN.clear()
            RECENT.clear()
            _bump()
