// Recycler report — a forensic case file for one recycler, with one exhibit per check.
import { BAND_HEX, CHECK_CODE, STATUS, bandTag, download, fmt, h, hideTip, icon, markdown, monthShort, openDrawer, pct, ratio, reveal, store, tip } from "../core.js";
import { claimsChart, responsive, s } from "../charts.js";

const MONO = "Source Code Pro", TXT = "Red Hat Text";

export function render(view, ctx) {
  const { recyclers, checks, meta } = store.data;
  const r = store.byId[ctx.arg] || recyclers[0];
  const idx = recyclers.indexOf(r);
  const go = (x) => { location.hash = `#/report/${x.id}`; };
  ctx.setCrumb(`${r.id} · ${r.name}`);
  ctx.setActions(h("button.btn.primary", { onclick: () => audit(r), disabled: !r.reasons.length }, icon("file"), h("span", "Generate audit notice")));

  const failed = new Set(r.reasons.map((x) => x.check));
  const over = r.months.filter((m) => m.t > r.limit_month);
  const peak = Math.max(...r.months.map((m) => m.t));
  const caseNo = `EPR-${r.id}-FY26`;

  // ------------------------------------------------------------ case header
  const picker = h("div.ds-picker",
    h("button.btn.icon-btn", { "aria-label": "Previous recycler", disabled: idx === 0, onclick: () => go(recyclers[idx - 1]) }, icon("chevL")),
    h("select.input", { "aria-label": "Switch recycler", onchange: (e) => go(store.byId[e.target.value]) },
      recyclers.map((x) => h("option", { value: x.id, selected: x.id === r.id }, `${String(x.rank).padStart(2, "0")}  ${x.id}  ${x.name}`))),
    h("button.btn.icon-btn", { "aria-label": "Next recycler", disabled: idx === recyclers.length - 1, onclick: () => go(recyclers[idx + 1]) }, icon("chevR")));

  const head = h("section.ds-head.dark", { style: { "--band": BAND_HEX[r.band] } },
    h("div.ds-top", h("span.tl", h("span.ref", "CASE FILE"), `  ${caseNo}  ·  Rank ${String(r.rank).padStart(2, "0")} of ${recyclers.length}  ·  ${meta.period}`), picker),
    h("div.ds-title",
      h("div.ds-who",
        h("h1.h-page", r.name),
        h("dl.ds-meta",
          h("div", h("dt", "Recycler ID"), h("dd.mono", r.id)),
          h("div", h("dt", "Location"), h("dd", r.state, h("span.mono", ` ${r.lat.toFixed(2)}°N ${r.lon.toFixed(2)}°E`))),
          h("div", h("dt", "Sanctioned load"), h("dd.mono", `${fmt(r.load_kw)} kW`)),
          h("div", h("dt", "Registered capacity"), h("dd.mono", `${fmt(r.capacity_tpa)} t/yr`)),
          h("div", h("dt", "Certified FY26"), h("dd.mono", `${fmt(r.t_out)} t`)))),
      h("div.ds-score",
        h("div.ds-score-n", fmt(r.score), h("span", "/100")),
        h("div.ds-score-meta", bandTag(r.band), h("div.ds-stamp" + (r.score >= 30 ? ".hot" : ""), STATUS[r.band]),
          h("div.ds-flags.mono", `${r.reasons.length} of 6 checks failed`)))),
    h("div.ds-finding",
      h("span.tl", "Principal finding"),
      h("p", r.reasons.length ? r.reasons[0].text : `Claims, truck movements, number patterns and certificate flows are all consistent with a real recycling operation. Highest month ${fmt(peak)} t, ${pct(peak / r.limit_month)} of physical capacity.`)));

  // -------------------------------------------------------------- exhibit A
  const chartPanel = h("section.ds-exA",
    h("div.ds-ex-head",
      h("span.ds-code" + (failed.has("physics") ? ".fail" : ""), "A"),
      h("div", h("h2.h-sec", "Monthly claims against physical capacity"),
        h("div.sub2", `A ${fmt(r.load_kw)} kW connection can melt at most ${fmt(r.limit_month)} t a month at ${meta.kwh_per_kg} kWh/kg`)),
      h("div.ds-legend",
        h("span", h("i.ln", { style: { background: over.length ? "var(--critical)" : "var(--accent)" } }), "Claimed"),
        h("span", h("i.dash"), "Physical capacity"),
        over.length ? h("span", h("i.area"), "Impossible excess") : null)),
    h("div.ds-chart-body", claimsChart(r)),
    h("div.ds-chart-foot",
      h("div", h("span.tl", "Months above capacity"), h("b" + (over.length ? ".neg" : ""), `${over.length} / ${r.months.length}`)),
      h("div", h("span.tl", "Claimed beyond the power supply"), h("b" + (over.length ? ".neg" : ""), `${fmt(over.reduce((a, m) => a + m.t - r.limit_month, 0))} t`)),
      h("div", h("span.tl", "Peak month against capacity"), h("b", peak > r.limit_month ? ratio(peak / r.limit_month) : pct(peak / r.limit_month)))));

  const register = h("section.ds-register",
    h("div.ds-reg-head", h("span.tl", "Check register"), h("span.tl", `${fmt(r.score)} / 100 pts`)),
    h("ol", checks.map((c) => {
      const why = r.reasons.find((x) => x.check === c.key);
      const sev = r.sev[c.key];
      return h("li" + (why ? ".fail" : ""),
        h("span.ds-code" + (why ? ".fail" : ""), CHECK_CODE[c.key]),
        h("div",
          h("div.ds-ck-row", h("b", c.label), h("span.mono", why ? `+${fmt(c.points * sev)}` : `0 / ${c.points}`)),
          h("p", why ? why.short : "Clear")));
    })));

  // ------------------------------------------------------------- exhibits
  const ex = (key, letter, title, viz, figures) => h("article.ds-ex" + (failed.has(key) ? ".fail" : ""),
    h("div.ds-ex-top", h("span.ds-code" + (failed.has(key) ? ".fail" : ""), letter), h("h3", title),
      h("span.ds-verdict", failed.has(key) ? "Failed" : r.sev[key] > 0 ? "Partial" : "Clear")),
    h("div.ds-ex-viz", viz),
    h("dl.ds-ex-figs", figures.map(([k, v, neg]) => h("div", h("dt", k), h("dd.mono" + (neg ? ".neg" : ""), v)))));

  const e = r.evidence;
  const w = r.worst_trip;
  const bf = e.benford;
  const share = (a, b) => (b ? a / b : 0);
  const exhibits = h("section.ds-exhibits",
    h("div.sec-head", h("span.ref", "§B"), h("h2.h-sec", "Forensic exhibits"),
      h("span.aside", "One exhibit per check, computed from simulated e-way bills, portal transfers and the sanctioned load")),
    h("div.ds-ex-grid",
      ex("physics", "E", "Electricity limit", vizPhysics(r), [
        ["Capacity / month", `${fmt(r.limit_month)} t`], ["Peak claim", `${fmt(peak)} t`, peak > r.limit_month],
        ["Over capacity", `${over.length} of 12 months`, over.length > 0]]),
      ex("mass_balance", "M", "Mass balance", vizMass(r, meta.max_yield), [
        ["Waste in by truck", `${fmt(r.t_in)} t`], ["Certified out", `${fmt(r.t_out)} t`, failed.has("mass_balance")],
        ["Implied yield", pct(share(r.t_out, r.t_in)), share(r.t_out, r.t_in) > meta.max_yield]]),
      ex("logistics", "T", "Truck logistics", vizSpeeds(e, meta.speed_limit_kmh), [
        ["E-way bills", fmt(r.n_bills)], ["Impossibly fast", `${fmt(r.n_impossible)} (${pct(share(r.n_impossible, r.n_bills))})`, r.n_impossible > 0],
        ["Fastest", w ? `${fmt(w.kmh)} km/h · ${w.city}` : "—", w && w.kmh > meta.speed_limit_kmh]]),
      ex("circular", "C", "Circular trading", vizFlows(r), [
        ["Passed on", `${fmt(r.out_total)} t`], ["To other recyclers", `${fmt(r.out_to_recyclers)} t`, failed.has("circular")],
        ["Ring", failed.has("circular") ? (store.data.network.rings.find((x) => x.includes(r.id)) || []).join(" → ") : "None found", failed.has("circular")]]),
      ex("benford", "B", "Benford digits", vizBenford(bf), [
        ["Truck weights", fmt(bf.n)], ["Leading 1", `${pct(share(bf.obs[0], bf.n))} vs 30%`, failed.has("benford")],
        ["χ² · p", `${fmt(bf.chi2, 0)} · ${bf.p < 0.001 ? bf.p.toExponential(1) : fmt(bf.p, 3)}`, failed.has("benford")]]),
      ex("deadline", "D", "Deadline rush", vizDeadline(e), [
        ["Passed on 15–31 Mar", `${fmt(r.out_rush)} t`], ["Share of the year", pct(share(r.out_rush, r.out_total)), r.sev.deadline > 0],
        ["Normal for 17 days", "≈ 5%"]])));

  // ---------------------------------------------------------- audit block
  const auditBlock = h("section.ds-audit",
    h("div", h("span.tl", h("span.ref", "§C"), "  Next step"),
      h("h2", r.reasons.length ? "Draft an inspection order" : "No audit recommended"),
      h("p", r.reasons.length
        ? `The notice lists every failed check with its evidence for ${r.name}, and the on-site checks an inspector should run.`
        : "No check failed for this recycler. It stays in routine monitoring.")),
    h("button.btn.primary", { onclick: () => audit(r), disabled: !r.reasons.length }, icon("file"), "Generate audit notice"));

  const top = h("div.ds-a-grid", chartPanel, register);
  view.append(head, h("div.sec-head.ds-a-head", h("span.ref", "§A"), h("h2.h-sec", "Exhibit A · Physical capacity"),
    h("span.aside", "The single strongest test: electricity cannot be faked on paper")), top, exhibits, auditBlock);
  reveal([head, chartPanel, register, exhibits, auditBlock]);
}

// ---------------------------------------------------------------- mini charts
function mini(height, draw) {
  return responsive(h("div.chart"), (W, animate) => {
    const svg = s("svg", { width: W, height, viewBox: `0 0 ${W} ${height}` });
    draw(svg, W, height, animate);
    return svg;
  });
}
const lbl = (x, y, t, o = {}) => s("text", { x, y, "font-size": 10, "font-family": MONO, fill: "var(--c-axis)", ...o }, t);
const hover = (el, html) => { el.addEventListener("pointermove", (ev) => tip(ev, html)); el.addEventListener("pointerleave", hideTip); return el; };

function vizPhysics(r) {
  return mini(118, (svg, W, H, an) => {
    const max = Math.max(r.limit_month, ...r.months.map((m) => m.t)) * 1.1, base = H - 16, bw = (W - 8) / 12;
    const y = (v) => base - (v / max) * (base - 6);
    r.months.forEach((m, i) => {
      const bad = m.t > r.limit_month;
      svg.append(hover(s("rect", { x: 4 + i * bw + 2, y: y(m.t), width: bw - 4, height: base - y(m.t), fill: bad ? "var(--c-crit)" : "var(--c-ink2)",
        opacity: bad ? 1 : 0.55, class: an ? "grow-y" : "", style: `--i:${i}` }), `<b>${monthShort(m.m)}</b><br>${fmt(m.t)} t claimed`));
    });
    svg.append(s("line", { x1: 0, x2: W, y1: y(r.limit_month), y2: y(r.limit_month), stroke: "var(--c-ink)", "stroke-dasharray": "4 3", "stroke-width": 1.25 }));
    svg.append(lbl(W - 2, y(r.limit_month) - 4, `LIMIT ${fmt(r.limit_month)} t`, { "text-anchor": "end", fill: "var(--c-ink)" }));
    svg.append(s("line", { x1: 0, x2: W, y1: base, y2: base, stroke: "var(--c-base)" }));
    svg.append(lbl(4, H - 3, "APR"), lbl(W - 4, H - 3, "MAR", { "text-anchor": "end" }));
  });
}

function vizMass(r, maxYield) {
  return mini(118, (svg, W, H, an) => {
    const possible = r.t_in * maxYield, max = Math.max(r.t_in, r.t_out) * 1.08, L = 96;
    const x = (v) => L + (v / max) * (W - L - 8);
    const rows = [["WASTE IN", r.t_in, "var(--c-ink2)", 0.55], ["MAX AT 95%", possible, "none", 1], ["CERTIFIED", r.t_out, r.t_out > possible ? "var(--c-crit)" : "var(--c-accent)", 1]];
    rows.forEach(([k, v, fill, op], i) => {
      const yy = 10 + i * 34;
      svg.append(lbl(0, yy + 13, k));
      svg.append(hover(s("rect", { x: L, y: yy, width: x(v) - L, height: 18, fill, opacity: op, stroke: fill === "none" ? "var(--c-ink)" : null,
        "stroke-dasharray": fill === "none" ? "3 2" : null, class: an ? "grow-x" : "", style: `--i:${i}` }), `<b>${k.toLowerCase()}</b><br>${fmt(v)} t`));
    });
    if (r.t_out > possible) {
      svg.append(s("line", { x1: x(possible), x2: x(possible), y1: 4, y2: H - 4, stroke: "var(--c-crit)", "stroke-width": 1 }));
      svg.append(lbl(x(possible) + 4, H - 4, `+${fmt(r.t_out - possible)} t unexplained`, { fill: "var(--c-crit)" }));
    }
  });
}

function vizSpeeds(e, limit) {
  return mini(118, (svg, W, H, an) => {
    const n = e.speeds.length, max = Math.max(...e.speeds, 1), base = H - 18, bw = (W - 4) / n;
    const names = ["0–20", "20–40", "40–60", "60–80", "80–160", "160–400", "400+"];
    e.speeds.forEach((c, i) => {
      const bad = e.speed_bins[i] >= limit, hh = c ? Math.max(2, (c / max) * (base - 14)) : 0;
      svg.append(hover(s("rect", { x: 2 + i * bw + 2, y: base - hh, width: bw - 4, height: hh, fill: bad ? "var(--c-crit)" : "var(--c-ink2)", opacity: bad ? 1 : 0.55,
        class: an ? "grow-y" : "", style: `--i:${i}` }), `<b>${names[i]} km/h</b><br>${c} trips`));
      if (c) svg.append(lbl(2 + i * bw + bw / 2, base - hh - 4, c, { "text-anchor": "middle", fill: bad ? "var(--c-crit)" : "var(--c-axis)" }));
      svg.append(lbl(2 + i * bw + bw / 2, H - 4, names[i], { "text-anchor": "middle", "font-size": 9 }));
    });
    const lx = 2 + 4 * bw;
    svg.append(s("line", { x1: lx, x2: lx, y1: 0, y2: base, stroke: "var(--c-ink)", "stroke-dasharray": "3 3" }));
    svg.append(lbl(lx + 4, 10, `${limit} km/h →`, { fill: "var(--c-ink)" }));
    svg.append(s("line", { x1: 0, x2: W, y1: base, y2: base, stroke: "var(--c-base)" }));
  });
}

function vizFlows(r) {
  const ring = store.data.network.rings.find((x) => x.includes(r.id));
  return mini(118, (svg, W, H, an) => {
    if (ring) {
      const cx = W / 2, cy = 56, R = 40;
      const pos = ring.map((_, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / ring.length; return [cx + Math.cos(a) * R * 1.5, cy + Math.sin(a) * R]; });
      ring.forEach((id, i) => {
        const [x1, y1] = pos[i], [x2, y2] = pos[(i + 1) % ring.length];
        const mx = (x1 + x2) / 2 - (y2 - y1) * 0.2, my = (y1 + y2) / 2 + (x2 - x1) * 0.2;
        const len = Math.hypot(x2 - x1, y2 - y1) * 1.1;
        svg.append(s("path", { d: `M${x1},${y1} Q${mx},${my} ${x2},${y2}`, fill: "none", stroke: "var(--c-crit)", "stroke-width": 2,
          class: an ? "draw" : "", style: `--len:${Math.ceil(len)};animation-delay:${200 + i * 160}ms` }));
      });
      ring.forEach((id, i) => {
        const [x, y] = pos[i], me = id === r.id;
        svg.append(s("rect", { x: x - 19, y: y - 10, width: 38, height: 20, fill: me ? "var(--c-crit)" : "var(--c-paper)", stroke: "var(--c-crit)", "stroke-width": 1.5 }));
        svg.append(s("text", { x, y: y + 4, "text-anchor": "middle", "font-size": 10.5, "font-family": MONO, fill: me ? "#fff" : "var(--c-ink)" }, id));
      });
      svg.append(lbl(W / 2, H - 4, "SAME CERTIFICATES, PASSED IN A LOOP", { "text-anchor": "middle", fill: "var(--c-crit)" }));
    } else {
      const toB = r.out_total - r.out_to_recyclers, max = r.out_total || 1;
      const x = (v) => (v / max) * W;
      svg.append(lbl(0, 22, "WHERE ITS CERTIFICATES WENT"));
      svg.append(s("rect", { x: 0, y: 34, width: x(toB), height: 20, fill: "var(--c-accent)", class: an ? "grow-x" : "" }));
      if (r.out_to_recyclers) svg.append(s("rect", { x: x(toB) + 2, y: 34, width: x(r.out_to_recyclers), height: 20, fill: "var(--c-high)" }));
      svg.append(lbl(0, 74, `BRANDS ${fmt(toB)} t`, { fill: "var(--c-ink)" }));
      svg.append(lbl(W, 74, `RECYCLERS ${fmt(r.out_to_recyclers)} t`, { "text-anchor": "end" }));
      svg.append(lbl(0, 104, "No closed loop in the transfer graph"));
    }
  });
}

function vizBenford(bf) {
  return mini(118, (svg, W, H, an) => {
    const base = H - 16, bw = (W - 4) / 9, n = bf.n || 1;
    const obs = bf.obs.map((c) => c / n), max = Math.max(...obs, ...bf.exp) * 1.1;
    const y = (v) => base - (v / max) * (base - 6);
    obs.forEach((v, i) => {
      const dev = Math.abs(v - bf.exp[i]) > 0.08;
      svg.append(hover(s("rect", { x: 2 + i * bw + 3, y: y(v), width: bw - 6, height: base - y(v), fill: dev ? "var(--c-crit)" : "var(--c-ink2)", opacity: dev ? 0.95 : 0.5,
        class: an ? "grow-y" : "", style: `--i:${i}` }), `<b>Leading digit ${i + 1}</b><br>Observed ${pct(v, 1)}<br>Benford ${pct(bf.exp[i], 1)}`));
      svg.append(lbl(2 + i * bw + bw / 2, H - 3, i + 1, { "text-anchor": "middle" }));
    });
    const pts = bf.exp.map((v, i) => `${2 + i * bw + bw / 2},${y(v)}`).join(" ");
    svg.append(s("polyline", { points: pts, fill: "none", stroke: "var(--c-accent)", "stroke-width": 1.75 }));
    bf.exp.forEach((v, i) => svg.append(s("circle", { cx: 2 + i * bw + bw / 2, cy: y(v), r: 2.5, fill: "var(--c-accent)" })));
    svg.append(lbl(W - 2, 10, "— BENFORD EXPECTED", { "text-anchor": "end", fill: "var(--c-accent)" }));
  });
}

function vizDeadline(e) {
  return mini(118, (svg, W, H, an) => {
    const ms = e.out_months, max = Math.max(...ms.map((m) => m.t), 1), base = H - 16, bw = (W - 4) / ms.length;
    const y = (v) => base - (v / max) * (base - 6);
    ms.forEach((m, i) => {
      const normal = m.t - m.rush;
      svg.append(hover(s("rect", { x: 2 + i * bw + 2, y: y(normal), width: bw - 4, height: base - y(normal), fill: "var(--c-ink2)", opacity: 0.5,
        class: an ? "grow-y" : "", style: `--i:${i}` }), `<b>${monthShort(m.m)}</b><br>${fmt(m.t)} t passed on`));
      if (m.rush) svg.append(hover(s("rect", { x: 2 + i * bw + 2, y: y(m.t), width: bw - 4, height: y(normal) - y(m.t), fill: "var(--c-crit)",
        class: an ? "fade-in" : "", style: "--i:14" }), `<b>15–31 March</b><br>${fmt(m.rush)} t in the final fortnight`));
    });
    svg.append(s("line", { x1: 0, x2: W, y1: base, y2: base, stroke: "var(--c-base)" }));
    svg.append(lbl(4, H - 3, "APR"), lbl(W - 4, H - 3, "MAR", { "text-anchor": "end" }));
  });
}

async function audit(r) {
  const body = h("div.memo", h("p.muted", "Preparing notice…"));
  const dl = h("button.btn", { disabled: true }, icon("download"), "Download .md");
  const cp = h("button.btn", { disabled: true }, icon("copy"), "Copy");
  openDrawer(`Audit notice · EPR-${r.id}-FY26`, body, [cp, dl]);
  try {
    const res = await fetch(`/api/audit?r=${encodeURIComponent(r.id)}`);
    if (!res.ok) throw new Error(`server answered ${res.status}`);
    const md = await res.text();
    body.innerHTML = markdown(md);
    body.classList.add("pop");
    dl.disabled = cp.disabled = false;
    dl.onclick = () => download(`audit_notice_${r.id}.md`, md, "text/markdown");
    cp.onclick = async () => {
      try { await navigator.clipboard.writeText(md); cp.lastChild.textContent = "Copied"; } catch { cp.lastChild.textContent = "Copy failed"; }
      setTimeout(() => { cp.lastChild.textContent = "Copy"; }, 1600);
    };
  } catch (err) {
    body.replaceChildren(h("p", "The audit notice could not be generated: ", String(err.message)));
  }
}
