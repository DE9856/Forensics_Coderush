"""Build web/assets/geo.json: India and neighbours as Mercator SVG paths (offline map).

Source: world-atlas countries-50m.json (Natural Earth, public domain; package ISC).
Usage: python tools/build_geo.py path/to/countries-50m.json
"""
import json
import math
import os
import sys

KEEP = {"356": "India", "586": "Pakistan", "524": "Nepal", "064": "Bhutan", "050": "Bangladesh", "144": "Sri Lanka",
        "156": "China", "104": "Myanmar", "004": "Afghanistan", "462": "Maldives"}
BOX = (60, 2, 102, 40)  # lon0, lat0, lon1, lat1 — drop rings wholly outside


def merc(lat):
    return math.degrees(math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)))


def proj(lon, lat):
    return lon * 10, -merc(lat) * 10


def main(src):
    topo = json.load(open(src))
    sx, sy = topo["transform"]["scale"]
    tx, ty = topo["transform"]["translate"]
    arcs = []
    for arc in topo["arcs"]:
        x = y = 0
        pts = []
        for dx, dy in arc:
            x += dx
            y += dy
            pts.append((x * sx + tx, y * sy + ty))
        arcs.append(pts)

    def ring(idx):
        out = []
        for i in idx:
            a = arcs[i] if i >= 0 else arcs[~i][::-1]
            out.extend(a if not out else a[1:])
        return out

    shapes = []
    for geo in topo["objects"]["countries"]["geometries"]:
        if geo.get("id") not in KEEP:
            continue
        polys = geo["arcs"] if geo["type"] == "MultiPolygon" else [geo["arcs"]]
        d = []
        for poly in polys:
            for r in poly:
                pts = ring(r)
                if all(not (BOX[0] <= lo <= BOX[2] and BOX[1] <= la <= BOX[3]) for lo, la in pts):
                    continue
                pp = [proj(lo, la) for lo, la in pts]
                simp = [pp[0]]
                for p in pp[1:]:  # drop points closer than 0.6 units (~0.06 deg)
                    if abs(p[0] - simp[-1][0]) + abs(p[1] - simp[-1][1]) > 0.6:
                        simp.append(p)
                if len(simp) < 4:
                    continue
                d.append("M" + "L".join(f"{x:.1f},{y:.1f}" for x, y in simp) + "Z")
        if d:
            shapes.append({"id": geo["id"], "name": KEEP[geo["id"]], "d": "".join(d)})
    out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web", "assets", "geo.json")
    json.dump({"projection": "mercator, x = lon*10, y = -mercY(lat)*10 (degrees)", "source": "Natural Earth via world-atlas",
               "shapes": shapes}, open(out, "w"), separators=(",", ":"))
    print(out, os.path.getsize(out), "bytes,", [s["name"] for s in shapes])


if __name__ == "__main__":
    main(sys.argv[1])
