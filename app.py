"""EPR-Forensics demo dashboard.  Run: streamlit run app.py"""
from html import escape

import networkx as nx
import plotly.graph_objects as go
import plotly.io as pio
import streamlit as st

from checks import (CERT_PRICE_RANGE, CHECK_LABELS, KWH_PER_KG, POINTS, audit_notice, find_rings, load_data,
                    max_tonnes_per_month, run_all, unsupported_tonnes)
from meter import verify_reading

st.set_page_config(page_title="EPR-Forensics", page_icon=":material/bolt:", layout="wide")

# ----------------------------------------------------------------- tokens
INK, MUTED, BORDER, RULE, TRACK = "#131416", "#5d625f", "#e1e6e2", "#eef1ef", "#e6ebe7"
ACCENT, NEG, POS = "#1b6c80", "#c4242a", "#1e7b4f"
BAND_COLORS = {"CRITICAL": "#c4242a", "HIGH": "#b7791f", "WATCH": "#d6b43c", "LOW": "#8fa89a"}
BAND_PILL = {"CRITICAL": ("#ffedea", "#831c1e"), "HIGH": ("#fdf0d8", "#6f4405"),
             "WATCH": ("#faf5dc", "#5e4f08"), "LOW": ("#e8f1eb", "#24503a")}
BAND_WORD = {"CRITICAL": "Critical", "HIGH": "High", "WATCH": "Watch", "LOW": "Low"}
FONT = "Red Hat Text, sans-serif"

pio.templates["epr"] = go.layout.Template(layout=dict(
    font=dict(family=FONT, size=13, color=INK),
    paper_bgcolor="#ffffff", plot_bgcolor="#ffffff",
    colorway=[ACCENT, "#2f70bb", "#a86f0c"],
    xaxis=dict(automargin=True, showgrid=False, linecolor="#cdd3cf", ticks="", tickfont=dict(color=MUTED, size=12), zeroline=False),
    yaxis=dict(automargin=True, gridcolor=RULE, zeroline=False, showline=False, tickfont=dict(color=MUTED, size=12),
               title=dict(font=dict(color=MUTED, size=12))),
    hoverlabel=dict(bgcolor="#ffffff", bordercolor=BORDER, font=dict(family=FONT, color=INK, size=13)),
    legend=dict(font=dict(color=MUTED, size=12), orientation="h", y=1.08, x=0),
    margin=dict(l=8, r=8, t=16, b=8), bargap=0.28,
))
pio.templates.default = "epr"
CHART_CFG = {"scrollZoom": False, "displayModeBar": False}

MARK_SVG = ("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'>"
            "<path d='M12 2.5a9.5 9.5 0 1 0 9.5 9.5' fill='none' stroke='%231b6c80' stroke-width='2.6' stroke-linecap='round'/>"
            "<path d='M13.2 6.5 8.6 13h3.2l-1 4.5L15.4 11h-3.2z' fill='%23131416'/></svg>")

st.markdown(f"""
<style>
:root {{ --ink:{INK}; --muted:{MUTED}; --border:{BORDER}; --rule:{RULE}; --accent:{ACCENT}; --neg:{NEG}; }}
.stApp {{ background:#eef2ee; }}
[data-testid="stHeader"] {{ background:transparent; }}
[data-testid="stSidebar"] {{ border-right:none; }}
[data-testid="stSidebarNav"]::before {{
  content:"EPR-Forensics"; display:block; padding:2px 0 2px 34px; margin:0 0 18px 14px;
  font:700 19px/26px "Red Hat Display",sans-serif; letter-spacing:-0.01em; color:var(--ink);
  background:url("{MARK_SVG}") no-repeat left center / 26px 26px; }}
[data-testid="stNavSectionHeader"] {{ text-transform:none !important; letter-spacing:0 !important;
  font-size:12px !important; color:var(--muted) !important; font-weight:500 !important; }}
[data-testid="stSidebarNavLink"] span {{ font-size:14px; }}
[data-testid="stMain"] {{ padding:8px 8px 8px 0; }}
[data-testid="stMainBlockContainer"] {{ background:#fff; border:1px solid var(--border); border-radius:16px;
  padding:30px 36px 56px; max-width:none; min-height:calc(100vh - 16px); }}
[data-testid="stHeaderActionElements"] {{ display:none; }}
[data-testid="stVerticalBlockBorderWrapper"] {{ border-color:var(--border) !important; border-radius:8px !important; }}
.stButton button[kind="primary"], .stDownloadButton button {{ background:var(--ink); border-color:var(--ink); color:#fff; }}
.stButton button[kind="primary"]:hover {{ background:#2b2e31; border-color:#2b2e31; color:#fff; }}
.num {{ font-variant-numeric:tabular-nums; }}
.title-row {{ display:flex; align-items:baseline; justify-content:space-between; gap:24px; }}
.title-row h1 {{ font:700 30px/1.15 "Red Hat Display",sans-serif; letter-spacing:-0.02em; margin:0; padding:0; color:var(--ink); }}
.sim {{ flex:none; font-size:12.5px; color:#6f4405; background:#fdf0d8; padding:3px 10px; border-radius:999px; font-weight:500; }}
.sub {{ font-size:16px; color:var(--muted); margin:6px 0 22px; max-width:900px; }}
.sub b {{ color:var(--ink); font-weight:600; }}
.kpis {{ display:grid; border:1px solid var(--border); border-radius:8px; margin-bottom:24px; }}
.kpi {{ padding:16px 20px; border-left:1px solid var(--border); }}
.kpi:first-child {{ border-left:none; }}
.kpi .lbl {{ font-size:13.5px; color:var(--muted); font-weight:500; }}
.kpi .val {{ font:500 30px/1.2 "Red Hat Display",sans-serif; margin-top:6px; font-variant-numeric:tabular-nums; letter-spacing:-0.01em; }}
.kpi .val .u {{ font-size:16px; color:var(--muted); margin-left:3px; font-weight:500; }}
.kpi .cap {{ font-size:12.5px; color:var(--muted); margin-top:4px; }}
.kpi.neg .val {{ color:var(--neg); }}
.sec {{ font:600 17px/1.3 "Red Hat Display",sans-serif; margin:4px 0 10px; color:var(--ink); }}
.sec .r {{ float:right; font:400 13px "Red Hat Text",sans-serif; color:var(--muted); }}
table.rk {{ width:100%; border-collapse:collapse; font-size:14px; border:none !important; margin:0; }}
table.rk th, table.rk td {{ border-left:none !important; border-right:none !important; border-top:none !important; background:transparent; }}
table.rk th {{ text-align:left; font-weight:500; font-size:12.5px; color:var(--muted); padding:0 10px 8px; border-bottom:1px solid var(--border); }}
table.rk td {{ padding:10px; border-bottom:1px solid var(--rule); vertical-align:middle; }}
table.rk tr:last-child td {{ border-bottom:none; }}
table.rk tr.hit:hover td {{ background:#f6f8f6; }}
table.rk .r {{ text-align:right; }}
table.rk a {{ color:var(--ink); text-decoration:none; font-weight:600; }}
table.rk a:hover {{ color:var(--accent); }}
.id {{ font-variant-numeric:tabular-nums; color:var(--muted); font-size:13px; }}
.meta {{ color:var(--muted); font-size:12.5px; margin-top:2px; }}
.bar {{ width:120px; height:8px; background:{TRACK}; border-radius:999px; display:inline-block; vertical-align:middle; margin-left:10px; }}
.bar i {{ display:block; height:100%; border-radius:999px; }}
.pill {{ display:inline-block; white-space:nowrap; font-size:12.5px; font-weight:600; padding:2px 10px; border-radius:999px; }}
.cells {{ display:inline-flex; gap:3px; }}
.cells i {{ width:14px; height:14px; border-radius:3px; display:inline-block; }}
.why {{ color:var(--muted); font-size:13px; max-width:420px; }}
.legend {{ font-size:12.5px; color:var(--muted); margin-top:10px; }}
.legend i {{ width:11px; height:11px; border-radius:3px; display:inline-block; vertical-align:-1px; margin:0 5px 0 14px; }}
.find {{ display:grid; grid-template-columns:190px 1fr; gap:4px 20px; padding:12px 0; border-bottom:1px solid var(--rule); font-size:15px; }}
.find:last-child {{ border-bottom:none; }}
.find b {{ font-weight:600; }}
.note {{ padding:12px 16px; border-radius:8px; font-size:15px; margin:6px 0 14px; }}
.note.bad {{ background:#ffedea; color:#831c1e; }} .note.good {{ background:#e8f1eb; color:#24503a; }}
.note.info {{ background:#eef3f5; color:#1d4652; }} .note.warn {{ background:#fdf0d8; color:#6f4405; }}
.verdict {{ border-radius:10px; padding:26px 28px; color:#fff; }}
.verdict .w {{ font:700 64px/1 "Red Hat Display",sans-serif; letter-spacing:-0.03em; }}
.verdict .d {{ font-size:18px; margin-top:10px; opacity:.92; }}
.verdict.bad {{ background:var(--neg); }} .verdict.good {{ background:{POS}; }}
.working {{ font-size:17px; line-height:1.9; font-variant-numeric:tabular-nums; margin:4px 0 20px; }}
.working b {{ font-weight:600; }}
.plan {{ position:relative; height:44px; margin:28px 0 30px; }}
.plan .t {{ position:absolute; top:14px; height:16px; background:{TRACK}; border-radius:3px; }}
.plan .ok {{ position:absolute; top:14px; height:16px; background:var(--accent); border-radius:3px 0 0 3px; }}
.plan .over {{ position:absolute; top:14px; height:16px; background:var(--neg); border-radius:0 3px 3px 0; }}
.plan .lim {{ position:absolute; top:4px; width:2px; height:36px; background:var(--ink); }}
.plan .ll {{ position:absolute; top:-18px; font-size:12.5px; color:var(--ink); white-space:nowrap; transform:translateX(-50%); font-weight:600; }}
.plan .cl {{ position:absolute; top:36px; font-size:12.5px; color:var(--muted); white-space:nowrap; transform:translateX(-100%); }}
.phone {{ width:280px; margin:8px auto; border:9px solid #1b1d1f; border-radius:36px; padding:22px 16px; min-height:470px; background:#fff; }}
.phone .h {{ font:700 18px "Red Hat Display",sans-serif; margin-bottom:14px; }}
.qr {{ display:grid; grid-template-columns:repeat(9,1fr); gap:3px; width:150px; margin:8px auto 18px; }}
.qr i {{ aspect-ratio:1; background:#1b1d1f; border-radius:1px; }} .qr i.o {{ background:transparent; }}
.phone .res {{ background:#e8f1eb; color:#24503a; border-radius:8px; padding:10px 12px; font-size:13.5px; line-height:1.5; }}
.phone .res.idle {{ background:#f3f5f3; color:var(--muted); }}
.side-note {{ font-size:12.5px; color:var(--muted); padding:14px 16px; line-height:1.5; }}
</style>
""", unsafe_allow_html=True)


@st.cache_resource
def get_all():
    d = load_data()
    ranking, bills, g = run_all(d)
    return d, ranking, bills, g


d, ranking, bills, g = get_all()
rec = d["recyclers"].set_index("recycler_id")
rank_idx = ranking.set_index("recycler_id")
brand_names = d["brands"].set_index("brand_id")["name"]


# ----------------------------------------------------------------- helpers
def html(s):
    st.markdown(s, unsafe_allow_html=True)


def header(title, sub=None):
    html(f"<div class='title-row'><h1>{escape(title)}</h1><span class='sim'>Simulated demo data</span></div>"
         + (f"<p class='sub'>{sub}</p>" if sub else "<div style='height:18px'></div>"))


def kpis(cells):
    """cells: list of (label, value, unit, caption, negative?)"""
    out = [f"<div class='kpis' style='grid-template-columns:repeat({len(cells)},1fr)'>"]
    for lbl, val, unit, cap, neg in cells:
        u = f"<span class='u'>{unit}</span>" if unit else ""
        c = f"<div class='cap'>{cap}</div>" if cap else ""
        out.append(f"<div class='kpi{' neg' if neg else ''}'><div class='lbl'>{lbl}</div><div class='val'>{val}{u}</div>{c}</div>")
    html("".join(out) + "</div>")


def pill(band):
    bg, ink = BAND_PILL[band]
    return f"<span class='pill' style='background:{bg};color:{ink}'>{BAND_WORD[band]}</span>"


def note(kind, text):
    html(f"<div class='note {kind}'>{text}</div>")


def sec(title, right=""):
    html(f"<div class='sec'>{title}<span class='r'>{right}</span></div>")


def short_reason(check, reason):
    if check == "logistics":
        return reason.split(". Worst")[0]
    if check == "circular":
        return reason.split(":")[0]
    return reason.split(" (")[0]


def cell_color(sev):
    if sev >= 0.999:
        return NEG
    if sev > 0:
        return "#e3a33b"
    return TRACK


def plot(fig, h):
    fig.update_layout(height=h)
    st.plotly_chart(fig, width="stretch", config=CHART_CFG, theme=None)


MONTHS = {"01": "Jan", "02": "Feb", "03": "Mar", "04": "Apr", "05": "May", "06": "Jun", "07": "Jul",
          "08": "Aug", "09": "Sep", "10": "Oct", "11": "Nov", "12": "Dec"}


def month_lbl(m):
    return f"{MONTHS[m[5:]]} {m[2:4]}"


# ------------------------------------------------------------------- pages
def page_overview():
    unsup = unsupported_tonnes(d, bills, ranking)
    unsup_total = sum(unsup.values())
    total = d["certificates"].tonnes_claimed.sum()
    lo, hi = (unsup_total * p / 1e5 for p in CERT_PRICE_RANGE)
    flagged = ranking[ranking.risk_score >= 30]
    top = ranking.iloc[0]
    tr = rec.loc[top.recycler_id]
    top_ratio = d["certificates"].query("recycler_id == @top.recycler_id").tonnes_claimed.max() / max_tonnes_per_month(tr["sanctioned_load_kw"])
    header("Who to audit first",
           f"<b>{len(flagged)} of {len(ranking)} recyclers</b> fail at least one physical or network check. "
           f"<b>{escape(top['name'])}</b> claims up to {top_ratio:.1f}× what its electricity connection allows.")
    kpis([
        ("Recyclers checked", f"{len(ranking)}", "", "6 checks each, none using their own paperwork", False),
        ("Flagged for audit", f"{len(flagged)}", f"of {len(ranking)}", f"{(ranking.band == 'CRITICAL').sum()} critical · score 30 or more", True),
        ("Tonnes possibly never recycled", f"{unsup_total:,.0f}", "t", f"{unsup_total / total:.0%} of {total:,.0f} t certified", True),
        ("Certificate value at stake", f"₹{lo:,.0f}–{hi:,.0f}", "lakh", "at Rs 870–2,500 per certificate", False),
    ])
    sec("Risk ranking", "Select a recycler to open its report")
    rows = ["<table class='rk'><tr><th>Recycler</th><th class='r'>Risk score</th><th>Band</th><th>Checks</th><th>Main finding</th></tr>"]
    for r in ranking.itertuples():
        sc = (f"<span class='num'>{r.risk_score:.0f}</span><span class='bar'><i style='width:{r.risk_score:.0f}%;"
              f"background:{BAND_COLORS[r.band]}'></i></span>")
        cells = "".join(f"<i title='{CHECK_LABELS[k]}' style='background:{cell_color(getattr(r, 'sev_' + k))}'></i>" for k in POINTS)
        why = short_reason(*r.reasons[0]) if r.reasons else "No red flags"
        if len(why) > 92:
            why = why[:90].rsplit(" ", 1)[0] + "…"
        rows.append(f"<tr class='hit'><td><a href='report?r={r.recycler_id}' target='_self'>{escape(r.name)}</a>"
                    f"<div class='meta'><span class='id'>{r.recycler_id}</span> · {escape(r.state)}</div></td>"
                    f"<td class='r'>{sc}</td><td>{pill(r.band)}</td><td><span class='cells'>{cells}</span></td>"
                    f"<td class='why'>{escape(why)}</td></tr>")
    html("".join(rows) + "</table>")
    html("<div class='legend'>Checks, left to right: physics · mass balance · truck logistics · circular trading · "
         f"Benford · deadline rush.<i style='background:{NEG}'></i>failed<i style='background:#e3a33b'></i>partial"
         f"<i style='background:{TRACK}'></i>clean</div>")


def page_report():
    ids = list(ranking.recycler_id)
    q = st.query_params.get("r")
    c1, _ = st.columns([1, 2])
    rid = c1.selectbox("Recycler", ids, index=ids.index(q) if q in ids else 0,
                       format_func=lambda r: f"{rec.loc[r, 'name']} · {r}")
    row = rank_idx.loc[rid]
    r = rec.loc[rid]
    html(f"<div class='title-row' style='margin-top:6px'><h1>{escape(r['name'])}</h1>"
         f"<span class='sim'>Simulated demo data</span></div>"
         f"<p class='sub'><span class='id'>{rid}</span> · {escape(r['state'])} · {r['sanctioned_load_kw']} kW sanctioned load · "
         f"{r['registered_capacity_tpa']:,} t/yr registered capacity</p>")

    c = d["certificates"][d["certificates"].recycler_id == rid]
    limit = max_tonnes_per_month(r["sanctioned_load_kw"])
    t_in = d["eway_bills"].loc[d["eway_bills"].recycler_id == rid, "tonnes"].sum()
    t_out = c.tonnes_claimed.sum()
    yld = t_out / t_in if t_in else 0
    kpis([
        ("Risk score", f"{row.risk_score:.0f}", "/ 100", f"{BAND_WORD[row.band]} · {row.n_flags} of 6 checks failed",
         row.band in ("CRITICAL", "HIGH")),
        ("Waste received by truck", f"{t_in:,.0f}", "t", f"{(d['eway_bills'].recycler_id == rid).sum()} e-way bills", False),
        ("Output certified", f"{t_out:,.0f}", "t", "Apr 2025 – Mar 2026", False),
        ("Implied yield", f"{yld:.0%}", "", "realistic is 80–90%; over 95% is impossible", yld > 0.95),
    ])

    left, right = st.columns([3, 2], gap="large")
    with left:
        sec("Monthly certificates against the electricity limit", f"limit {limit:,.0f} t/month at {r['sanctioned_load_kw']} kW")
        over = c.tonnes_claimed > limit
        fig = go.Figure(go.Bar(x=[month_lbl(m) for m in c.month], y=c.tonnes_claimed,
                               marker_color=[NEG if o else ACCENT for o in over], marker_line_width=0,
                               hovertemplate="%{x}: %{y:,.0f} t<extra></extra>"))
        fig.add_hline(y=limit, line_dash="dash", line_color=INK, line_width=2,
                      annotation_text=f"Physical maximum {limit:,.0f} t", annotation_position="bottom right",
                      annotation_font=dict(size=13, color=INK), annotation_bgcolor="rgba(255,255,255,.92)")
        top = max(c.tonnes_claimed.max(), limit) * 1.15
        fig.update_layout(yaxis=dict(range=[0, top], ticksuffix=" t"), showlegend=False)
        plot(fig, 340)
    with right:
        sec("Findings", f"{row.n_flags} of 6 checks")
        if row.reasons:
            html("".join(f"<div class='find'><b>{CHECK_LABELS[k]}</b><span>{escape(reason)}</span></div>"
                         for k, reason in row.reasons))
        else:
            note("good", "No red flags across all six checks.")
        st.write("")
        if st.button("Generate audit notice", type="primary", disabled=not row.reasons):
            st.session_state["audit_for"] = rid
    if st.session_state.get("audit_for") == rid:
        memo = audit_notice(rid, d, ranking)
        with st.container(border=True):
            st.markdown(memo)
        st.download_button("Download audit notice", memo, file_name=f"audit_notice_{rid}.md", mime="text/markdown")


def page_calculator():
    header("Physics check",
           f"Melting and re-pelletising plastic takes at least <b>{KWH_PER_KG} kWh per kg</b>, the lowest lab value, "
           "so the limit is generous to the recycler. Claim more than the connection can power and the certificates "
           "are impossible.")
    left, right = st.columns([2, 3], gap="large")
    with left:
        with st.container(border=True):
            kw = st.number_input("Sanctioned electricity load (kW)", min_value=1, value=100, step=10)
            hours = st.number_input("Operating hours per day", min_value=1, max_value=24, value=24)
            claimed = st.number_input("Certificates claimed this month (tonnes)", min_value=0, value=600, step=50)
    kwh = kw * hours * 30
    mx = kwh / (KWH_PER_KG * 1000)
    with right:
        html(f"<div class='working'>{kw:,} kW × {hours} h × 30 days = <b>{kwh:,.0f} kWh</b><br>"
             f"{kwh:,.0f} kWh ÷ {KWH_PER_KG * 1000:.0f} kWh per tonne = <b>at most {mx:,.0f} t this month</b></div>")
        scale = max(claimed, mx) * 1.08 or 1
        okw = min(claimed, mx) / scale * 100
        overw = max(0, claimed - mx) / scale * 100
        limx = mx / scale * 100
        html(f"<div class='plan'><div class='t' style='left:0;width:{limx}%'></div>"
             f"<div class='ok' style='left:0;width:{okw}%'></div>"
             f"<div class='over' style='left:{limx}%;width:{overw}%'></div>"
             f"<div class='lim' style='left:{limx}%'></div><div class='ll' style='left:{limx}%'>limit {mx:,.0f} t</div>"
             f"<div class='cl' style='left:{okw + overw}%'>claimed {claimed:,} t</div></div>")
        verdict = claimed > mx
        if verdict:
            html(f"<div class='verdict bad'><div class='w'>Impossible</div>"
                 f"<div class='d'>{claimed / mx:.1f}× what a {kw:,} kW connection can melt in a month</div></div>")
        else:
            html(f"<div class='verdict good'><div class='w'>Possible</div>"
                 f"<div class='d'>{claimed / mx:.0%} of the physical limit</div></div>")

    st.write("")
    sec("The same check on every recycler", "worst month claimed ÷ what its connection allows")
    worst = d["certificates"].groupby("recycler_id").tonnes_claimed.max()
    ratio = (worst / rec["sanctioned_load_kw"].map(max_tonnes_per_month)).sort_values()
    fig = go.Figure(go.Bar(x=list(ratio.index), y=ratio.values, customdata=[rec.loc[x, "name"] for x in ratio.index],
                           marker_color=[NEG if v > 1 else ACCENT for v in ratio.values], marker_line_width=0,
                           text=[f"{v:.1f}×" if v > 1 else "" for v in ratio.values], textposition="outside",
                           cliponaxis=False, textfont=dict(size=14, color=NEG),
                           hovertemplate="%{customdata}: %{y:.2f}× the limit<extra></extra>"))
    fig.add_hline(y=1, line_dash="dash", line_color=INK, line_width=2, annotation_text="physical limit 1×",
                  annotation_position="top left", annotation_bgcolor="rgba(255,255,255,.92)", annotation_font=dict(size=13, color=INK))
    fig.update_layout(yaxis=dict(range=[0, ratio.max() * 1.18], ticksuffix="×", dtick=1), xaxis=dict(tickangle=0), bargap=0.35)
    plot(fig, 300)


def page_map():
    bad = bills[bills.impossible]
    header("Risk map", f"<b>{len(bad)} truck trips</b> in the e-way bills could only have happened at more than "
                       f"80 km/h door to door, the fastest at <b>{bad.kmh.max():,.0f} km/h</b>.")
    left, right = st.columns([5, 2], gap="large")
    routes = bad.groupby(["recycler_id", "origin_city"]).agg(
        n=("bill_id", "size"), olat=("origin_lat", "first"), olon=("origin_lon", "first"), lat=("lat", "first"),
        lon=("lon", "first"), kmh=("kmh", "max"), km=("km", "first"), hrs=("hours", "min")).reset_index()
    with left:
        fig = go.Figure()
        for r in routes.itertuples():
            fig.add_trace(go.Scattergeo(lat=[r.olat, r.lat], lon=[r.olon, r.lon], mode="lines", showlegend=False,
                                        line=dict(width=1.5 + r.n / 8, color="rgba(196,36,42,.7)"), hoverinfo="text",
                                        text=f"{r.origin_city} → {r.recycler_id}: {r.n} trucks, {r.km:,.0f} km"))
        cities = d["eway_bills"].groupby("origin_city")[["origin_lat", "origin_lon"]].first().reset_index()
        fig.add_trace(go.Scattergeo(lat=cities.origin_lat, lon=cities.origin_lon, mode="markers+text", text=cities.origin_city,
                                    textposition="middle left", marker=dict(size=5, color=MUTED), name="Waste source city",
                                    textfont=dict(size=12, color=MUTED, family=FONT), hoverinfo="skip"))
        claimed_tot = d["certificates"].groupby("recycler_id").tonnes_claimed.sum()
        mp = ranking.merge(d["recyclers"][["recycler_id", "lat", "lon"]], on="recycler_id")
        for bnd in ["LOW", "WATCH", "HIGH", "CRITICAL"]:
            grp = mp[mp.band == bnd]
            fig.add_trace(go.Scattergeo(
                lat=grp.lat, lon=grp.lon, mode="markers", name=BAND_WORD[bnd] + " risk",
                marker=dict(size=[9 + claimed_tot[x] / 450 for x in grp.recycler_id], color=BAND_COLORS[bnd],
                            line=dict(width=1.5, color="#fff"), opacity=0.95),
                text=[f"{x.recycler_id} · {x.name}<br>Score {x.risk_score:.0f}" for x in grp.itertuples()], hoverinfo="text"))
        fig.add_trace(go.Scattergeo(lat=[7.6, 24.6], lon=[70.5, 83.5], mode="markers", marker=dict(size=1, opacity=0),
                                    hoverinfo="skip", showlegend=False))  # pads the fitted view
        fig.update_geos(projection_type="mercator", fitbounds="locations", showcountries=True, countrycolor="#c9d1cb",
                        showland=True, landcolor="#f1f4f1", showocean=True, oceancolor="#ffffff", showlakes=False,
                        showsubunits=True, subunitcolor="#dde3de", coastlinecolor="#b9c3bc", showframe=False, resolution=50)
        fig.update_layout(margin=dict(l=0, r=0, t=0, b=0),
                          legend=dict(y=0.02, x=0.01, bgcolor="rgba(255,255,255,.85)", orientation="v"))
        plot(fig, 640)
    with right:
        sec("Impossible routes")
        rows = ["<table class='rk'><tr><th>Route</th><th class='r'>Trucks</th><th class='r'>Fastest</th></tr>"]
        for r in routes.sort_values("kmh", ascending=False).itertuples():
            rows.append(f"<tr><td><b>{r.origin_city}</b> → {r.recycler_id}<div class='meta'>{r.km:,.0f} km in {r.hrs:.1f} h</div></td>"
                        f"<td class='r num'>{r.n}</td><td class='r num'>{r.kmh:,.0f} km/h</td></tr>")
        html("".join(rows) + "</table>")
        html("<div class='legend'>Dot size is tonnes claimed. Indian trucks average far below 80 km/h door to door.</div>")


def page_network():
    rings = find_rings(g)
    header("Certificate network",
           "Genuine certificates flow one way, recycler to brand. "
           + (f"<b>{' → '.join(rings[0] + rings[0][:1])}</b> pass the same certificates in a circle, then dump them on "
              "brands in the last week of March." if rings else "No circular trading found."))
    ring_nodes = sorted({n for cyc in rings for n in cyc})
    ring_edges = {(a, b) for cyc in rings for a, b in zip(cyc, cyc[1:] + cyc[:1])}
    others = sorted(n for n in g if n.startswith("R") and n not in ring_nodes)
    brands = sorted(n for n in g if n.startswith("B"))
    pos = nx.shell_layout(g, nlist=[ring_nodes, others, brands], scale=1)
    for n in ring_nodes:
        pos[n] = pos[n] * 0.62
    left, right = st.columns([5, 2], gap="large")
    with left:
        fig = go.Figure()
        for a, b in g.edges():
            if (a, b) in ring_edges:
                continue
            fig.add_trace(go.Scatter(x=[pos[a][0], pos[b][0]], y=[pos[a][1], pos[b][1]], mode="lines",
                                     line=dict(width=1, color="#d5dcd7"), hoverinfo="skip", showlegend=False))
        for a, b in ring_edges:
            fig.add_annotation(x=pos[b][0], y=pos[b][1], ax=pos[a][0], ay=pos[a][1], xref="x", yref="y", axref="x",
                               ayref="y", showarrow=True, arrowhead=2, arrowsize=0.9, arrowwidth=5, standoff=19,
                               startstandoff=19, arrowcolor=NEG)
        rn = [n for n in g if n.startswith("R")]
        fig.add_trace(go.Scatter(
            x=[pos[n][0] for n in rn], y=[pos[n][1] for n in rn], mode="markers+text", text=rn,
            textposition="middle center", textfont=dict(color="#fff", size=11, family=FONT), showlegend=False,
            marker=dict(size=32, color=[BAND_COLORS[rank_idx.loc[n, "band"]] for n in rn], line=dict(width=0)),
            hovertext=[f"{n} · {rec.loc[n, 'name']} · score {rank_idx.loc[n, 'risk_score']:.0f}" for n in rn],
            hoverinfo="text"))
        fig.add_trace(go.Scatter(
            x=[pos[n][0] for n in brands], y=[pos[n][1] for n in brands], mode="markers+text",
            text=[f"{n} {brand_names[n]}" for n in brands], textposition="bottom center", showlegend=False,
            textfont=dict(color=MUTED, size=12), marker=dict(size=22, symbol="square", color=INK),
            hovertext=[f"{n} · {brand_names[n]}" for n in brands], hoverinfo="text"))
        fig.update_layout(xaxis=dict(visible=False, range=[-1.25, 1.25]), yaxis=dict(visible=False, range=[-1.2, 1.12]),
                          margin=dict(l=0, r=0, t=0, b=0))
        plot(fig, 620)
        html(f"<div class='legend' style='margin-left:-14px'><i style='background:{INK}'></i>brand"
             f"<i style='background:{BAND_COLORS['LOW']};border-radius:50%'></i>recycler, coloured by risk"
             f"<i style='background:{NEG}'></i>certificate ring</div>")
    with right:
        t = d["transfers"]
        ring_t = t[[(a, b) in ring_edges for a, b in zip(t.from_id, t.to_id)]].sort_values("date")
        sec("Transfers inside the ring", f"{len(ring_t)} transfers")
        kpis([("Passed around in circles", f"{ring_t.tonnes.sum():,.0f}", "t", "15–24 March 2026", True)])
        rows = ["<table class='rk'><tr><th>Date</th><th>From → to</th><th class='r'>Tonnes</th></tr>"]
        for r in ring_t.head(9).itertuples():
            rows.append(f"<tr><td class='num'>{r.date:%d %b}</td><td>{r.from_id} → {r.to_id}</td>"
                        f"<td class='r num'>{r.tonnes:,.1f}</td></tr>")
        html("".join(rows) + "</table>")
        html(f"<div class='legend'>Showing 9 of {len(ring_t)}.</div>")


def page_brand():
    t = d["transfers"][d["transfers"].to_id.str.startswith("B")].copy()
    t["band"] = t.from_id.map(rank_idx["band"])
    t["risky"] = t.band.isin(["CRITICAL", "HIGH"])
    share = t.groupby("to_id").apply(lambda x: x.loc[x.risky, "tonnes"].sum() / x.tonnes.sum(), include_groups=False)
    c1, _ = st.columns([1, 2])
    bids = list(brand_names.index)
    bid = c1.selectbox("Brand", bids, index=bids.index(share.idxmax()), format_func=lambda b: f"{brand_names[b]} · {b}")
    bt = t[t.to_id == bid]
    rs = share[bid]
    header(f"Are the certificates {brand_names[bid]} bought real?",
           "Brands face penalties when certificates turn out to be fake. "
           + (f"<b>{rs:.0%}</b> of the certificates this brand bought come from recyclers flagged for audit."
              if rs > 0.10 else f"Only {rs:.0%} come from recyclers flagged for audit."))
    kpis([("Certificates bought", f"{bt.tonnes.sum():,.0f}", "t", "FY 2025–26", False),
          ("From flagged recyclers", f"{bt.loc[bt.risky, 'tonnes'].sum():,.0f}", "t", "critical or high band", rs > 0.10),
          ("Share at risk", f"{rs:.0%}", "", "replace before filing annual EPR returns" if rs > 0.10 else "within tolerance",
           rs > 0.10)])
    left, right = st.columns([3, 2], gap="large")
    with left:
        sec("Where the certificates came from", "tonnes by source recycler")
        by = bt.groupby(["from_id", "band"]).tonnes.sum().reset_index().sort_values("tonnes")
        fig = go.Figure(go.Bar(y=[f"{rec.loc[x, 'name']}  " for x in by.from_id], x=by.tonnes, orientation="h",
                               marker_color=[BAND_COLORS[b] for b in by.band], marker_line_width=0,
                               text=[f"{v:,.0f} t" for v in by.tonnes], textposition="outside", cliponaxis=False,
                               hovertemplate="%{y}: %{x:,.0f} t<extra></extra>"))
        fig.update_layout(xaxis=dict(showticklabels=False, showgrid=False, showline=False),
                          yaxis=dict(gridcolor="rgba(0,0,0,0)"), margin=dict(l=8, r=60, t=4, b=4), bargap=0.35)
        plot(fig, 40 + 34 * len(by))
        html("<div class='legend' style='margin-left:-14px'>" + "".join(
            f"<i style='background:{BAND_COLORS[b]}'></i>{BAND_WORD[b]}" for b in ["CRITICAL", "HIGH", "WATCH", "LOW"]) + "</div>")
    with right:
        sec("Safer suppliers", "low risk band")
        safe = ranking[ranking.band == "LOW"].merge(d["recyclers"][["recycler_id", "registered_capacity_tpa"]], on="recycler_id")
        rows = ["<table class='rk'><tr><th>Recycler</th><th class='r'>Score</th><th class='r'>Capacity</th></tr>"]
        for r in safe.itertuples():
            rows.append(f"<tr><td><b>{escape(r.name)}</b><div class='meta'>{r.recycler_id} · {escape(r.state)}</div></td>"
                        f"<td class='r num'>{r.risk_score:.0f}</td><td class='r num'>{r.registered_capacity_tpa:,} t/yr</td></tr>")
        html("".join(rows) + "</table>")


def page_meter():
    header("Tamper-proof meter",
           "Each electricity reading is signed when it is taken. Change one number afterwards and its signature stops "
           "matching, so only untouched readings count as evidence. <b>Software simulation</b> of an ESP32 and "
           "energy-sensor device, using HMAC-SHA256.")
    c1, _ = st.columns([1, 2])
    mid = c1.selectbox("Meter at recycler", ["R07", "R01"], format_func=lambda r: f"{rec.loc[r, 'name']} · {r}")
    m = d["meter_readings"][d["meter_readings"].recycler_id == mid].reset_index(drop=True)
    st.session_state.setdefault("meter_ver", 0)
    st.session_state.setdefault("tamper", {})
    for (t_rid, t_date), t_kwh in st.session_state.tamper.items():
        if t_rid == mid:
            m.loc[m.date == t_date, "kwh"] = t_kwh
    left, right = st.columns([3, 2], gap="large")
    with left:
        with st.container(border=True):
            html("<div class='sec' style='margin:0 0 4px'>Play the fraudster</div>"
                 "<div class='meta' style='margin-bottom:8px'>Inflate one day's reading so the claims look possible.</div>")
            f1, f2, f3 = st.columns([2, 2, 1.6], vertical_alignment="bottom")
            t_date = f1.selectbox("Day", list(m.date), index=9, key=f"tdate_{mid}")
            t_kwh = f2.number_input("Fake reading (kWh)", min_value=0.0, value=25000.0, step=1000.0, key=f"tkwh_{mid}")
            if f3.button("Tamper with reading", type="primary", width="stretch"):
                st.session_state.tamper[(mid, t_date)] = round(t_kwh, 1)
                st.session_state.meter_ver += 1
                st.rerun()
        edited = st.data_editor(m[["date", "kwh", "signature"]], hide_index=True, width="stretch", height=360,
                                disabled=["date", "signature"], key=f"meter_{mid}_{st.session_state.meter_ver}",
                                column_config={"date": "Date", "kwh": st.column_config.NumberColumn("kWh", format="%.1f"),
                                               "signature": st.column_config.TextColumn("Signature")})
        if st.button("Reset readings"):
            st.session_state.tamper = {}
            st.session_state.meter_ver += 1
            st.rerun()
    ok = [verify_reading(mid, r.date, r.kwh, r.signature) for r in edited.itertuples()]
    edited = edited.assign(valid=ok)
    with right:
        n_bad = len(ok) - sum(ok)
        if n_bad:
            html(f"<div class='verdict bad'><div class='w' style='font-size:40px'>Signature invalid</div>"
                 f"<div class='d'>{n_bad} reading{'s' if n_bad > 1 else ''} changed after signing</div></div>")
            st.write("")
            for r in edited[~edited.valid].itertuples():
                note("bad", f"{r.date}: {r.kwh:,.1f} kWh does not match its signature. Excluded from evidence.")
        else:
            html(f"<div class='verdict good'><div class='w' style='font-size:40px'>All signatures valid</div>"
                 f"<div class='d'>{len(ok)} readings, March 2026</div></div>")
            st.write("")
        verified_kwh = edited.loc[edited.valid, "kwh"].sum()
        max_t = verified_kwh / (KWH_PER_KG * 1000)
        claim = d["certificates"].query("recycler_id == @mid and month == '2026-03'").tonnes_claimed.iloc[0]
        html(f"<div class='working'>Verified energy, March 2026: <b>{verified_kwh:,.0f} kWh</b><br>"
             f"÷ {KWH_PER_KG * 1000:.0f} kWh per tonne = <b>at most {max_t:,.0f} t</b><br>"
             f"Certificates claimed: <b>{claim:,.0f} t</b></div>")
        if claim > max_t:
            note("bad", f"Claims are <b>{claim / max_t:.1f}×</b> what the metered electricity could process.")
        else:
            note("good", "Claims are consistent with metered electricity.")


QR_ON = {(0, 0), (0, 1), (0, 2), (1, 0), (1, 2), (2, 0), (2, 1), (2, 2), (0, 6), (0, 7), (0, 8), (1, 6), (1, 8), (2, 6),
         (2, 7), (2, 8), (6, 0), (6, 1), (6, 2), (7, 0), (7, 2), (8, 0), (8, 1), (8, 2), (4, 4), (3, 4), (4, 3), (5, 5),
         (4, 6), (6, 4), (3, 6), (5, 7), (7, 5), (8, 6), (6, 7), (8, 8), (4, 1), (5, 2), (1, 4), (3, 0), (7, 7)}


def page_qr():
    header("QR ground truth",
           "Since 1 July 2025 plastic packaging must carry a QR code or barcode. If waste collectors scan it at pickup, "
           "each brand gets bottom-up evidence of how much of its plastic really comes back. "
           "<b>Illustrative mockup, roadmap feature.</b>")
    scans = [("B01", "1 L bottle", "PET", "Pune"), ("B03", "chips pouch", "MLP", "Bengaluru"),
             ("B04", "500 ml bottle", "PET", "Chennai"), ("B06", "detergent tub", "PP", "Hyderabad"),
             ("B02", "shampoo bottle", "HDPE", "Mumbai"), ("B05", "spice pouch", "LDPE", "Surat")]
    st.session_state.setdefault("scan_n", 0)
    left, right = st.columns([2, 5], gap="large")
    with left:
        n = st.session_state.scan_n
        if n:
            b, item, poly, city = scans[(n - 1) % len(scans)]
            res = (f"<div class='res'><b>Scanned</b><br>{brand_names[b]} · {item}<br>{poly} · logged at {city}<br>"
                   f"Scans this session: {n}</div>")
        else:
            res = "<div class='res idle'>Point the camera at the code on the packaging.</div>"
        qr = "".join(f"<i class='{'' if (i, j) in QR_ON else 'o'}'></i>" for i in range(9) for j in range(9))
        html(f"<div class='phone'><div class='h'>Kabadi Scan</div><div class='qr'>{qr}</div>{res}</div>")
        if st.button("Scan packaging", type="primary", width="stretch"):
            st.session_state.scan_n += 1
            st.rerun()
    with right:
        sec("Claimed recycled vs packaging scanned back", "tonnes, FY 2025–26, mockup data")
        claimed_b = d["transfers"][d["transfers"].to_id.str.startswith("B")].groupby("to_id").tonnes.sum()
        scanned_b = d["qr_scans"].groupby("brand_id").tonnes_scanned_back.sum().reindex(claimed_b.index)
        xs = [brand_names[b] for b in claimed_b.index]
        fig = go.Figure([go.Bar(x=xs, y=claimed_b.values, name="Claimed recycled through certificates", marker_color="#cfd6d1"),
                         go.Bar(x=xs, y=scanned_b.values, name="Packaging scanned back", marker_color=ACCENT)])
        fig.update_layout(barmode="group", yaxis=dict(ticksuffix=" t"), bargap=0.3, bargroupgap=0.06)
        plot(fig, 430)
        ratio = scanned_b.sum() / claimed_b.sum()
        note("info", f"Across all brands only <b>{ratio:.0%}</b> of the plastic claimed as recycled was scanned back "
                     "(illustrative numbers).")


SAT = {
    "R01": dict(bales=(34, 38), lights=[52, 54, 55, 53, 56, 57, 55, 58, 57, 56, 58, 59],
                note="Yard stock and night-time activity are consistent with its claims."),
    "R05": dict(bales=(3, 2), lights=[11, 12, 10, 11, 12, 11, 10, 12, 11, 10, 11, 12],
                note="Claims more than 4,000 t a year, but the yard is nearly empty and the plant is dark at night."),
    "R07": dict(bales=(6, 7), lights=[20, 22, 21, 20, 23, 21, 22, 20, 21, 22, 21, 23],
                note="A small yard and modest activity, far below 600 t a month of claims."),
}


def page_satellite():
    header("Satellite check",
           "Are waste bales physically in the yard, and is the plant lit at night? <b>Illustrative mockup, roadmap "
           "feature.</b> Satellite evidence supports an audit; it is not proof on its own.")
    c1, _ = st.columns([1, 2])
    sid = c1.selectbox("Plant", list(SAT), index=1, format_func=lambda r: f"{rec.loc[r, 'name']} · {r}")
    s = SAT[sid]
    note("warn" if sid != "R01" else "good", s["note"])

    def yard(n_bales, title):
        f = go.Figure()
        f.add_shape(type="rect", x0=0, y0=0, x1=10, y1=6, fillcolor="#d9d2c0", line=dict(color="#b9ae94", width=1.5),
                    layer="below")
        f.add_shape(type="rect", x0=6.5, y0=3.5, x1=9.6, y1=5.7, fillcolor="#9aa3a0", line=dict(width=0), layer="below")
        f.add_annotation(x=8.05, y=4.6, text="shed", showarrow=False, font=dict(color="#fff", size=12))
        xs = [0.6 + (i % 10) * 0.55 for i in range(n_bales)]
        ys = [0.6 + (i // 10) * 0.7 for i in range(n_bales)]
        f.add_trace(go.Scatter(x=xs, y=ys, mode="markers", hoverinfo="skip",
                               marker=dict(symbol="square", size=16, color=ACCENT, line=dict(width=0))))
        f.update_layout(showlegend=False, plot_bgcolor="#a7b8a3", margin=dict(l=0, r=0, t=0, b=0),
                        xaxis=dict(visible=False, range=[-0.3, 10.3]), yaxis=dict(visible=False, range=[-0.3, 6.3]))
        sec(title, f"{n_bales} bales detected")
        plot(f, 260)

    y1, y2 = st.columns(2, gap="large")
    with y1:
        yard(s["bales"][0], "Yard, March 2025")
    with y2:
        yard(s["bales"][1], "Yard, March 2026")
    sec("Night-time light index", "illustrative")
    months = [month_lbl(m) for m in d["certificates"].month.unique()]
    lf = go.Figure(go.Scatter(x=months, y=s["lights"], mode="lines", line=dict(color=ACCENT, width=2.5),
                              hovertemplate="%{x}: %{y}<extra></extra>"))
    lf.update_layout(yaxis=dict(range=[0, 70], dtick=20))
    plot(lf, 220)


# ------------------------------------------------------------- navigation
pg = st.navigation({
    "Investigate": [
        st.Page(page_overview, title="Risk ranking", icon=":material/format_list_numbered:", url_path="ranking",
                default=True),
        st.Page(page_report, title="Recycler report", icon=":material/description:", url_path="report"),
        st.Page(page_map, title="Risk map", icon=":material/map:", url_path="map"),
        st.Page(page_network, title="Certificate network", icon=":material/hub:", url_path="network"),
    ],
    "Live checks": [
        st.Page(page_calculator, title="Physics check", icon=":material/bolt:", url_path="physics"),
        st.Page(page_meter, title="Tamper-proof meter", icon=":material/verified_user:", url_path="meter"),
    ],
    "For brands": [
        st.Page(page_brand, title="Brand due diligence", icon=":material/storefront:", url_path="brand"),
    ],
    "Roadmap mockups": [
        st.Page(page_qr, title="QR ground truth", icon=":material/qr_code_scanner:", url_path="qr"),
        st.Page(page_satellite, title="Satellite check", icon=":material/satellite_alt:", url_path="satellite"),
    ],
})
st.sidebar.markdown("<div class='side-note'>Demo data is simulated. Recycler and brand names are fictional; fraud "
                    "patterns are modelled on documented real cases.<br><br>Every check uses data the rules already "
                    "require: sanctioned load, e-way bills and CPCB portal transfers.</div>", unsafe_allow_html=True)
pg.run()
