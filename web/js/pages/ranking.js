// Risk ranking — the landing page and the product's centrepiece.
import { BAND_HEX, BAND_WORD, CHECK_CODE, CHECK_NOUN, bandTag, download, esc, fmt, h, hideTip, icon, pct, reducedMotion, reveal, store, tip, withTip } from "../core.js";
import { responsive, s } from "../charts.js";

const BANDS = ["LOW", "WATCH", "HIGH", "CRITICAL"];
const ZONES = { LOW: [0, 10], WATCH: [10, 30], HIGH: [30, 60], CRITICAL: [60, 100] };
const THRESHOLD = 30;

export function render(view, ctx) {
  const { recyclers, impact, checks, meta, routes } = store.data;
  const state = { band: "ALL", q: "", sort: "score", dir: -1, sel: recyclers[0].id };
  const flagged = recyclers.filter((r) => r.score >= THRESHOLD);
  const totalOut = recyclers.reduce((a, r) => a + r.t_out, 0);

  ctx.setActions(h("button.btn", { onclick: () => exportCsv(recyclers, checks) }, icon("download"), h("span", "Export CSV")));

  // ------------------------------------------------------------- masthead
  const intro = h("section.rk-intro",
    h("div.rk-title",
      h("div.tl", "Case file EPR-FY26 · Plastic EPR certificates · Simulated register extract"),
      h("h1.h-hero", "Follow the evidence.", h("br"), h("span.rk-h2", "Find the fraud."))),
    h("div.rk-brief",
      h("p.rk-lede", "Six forensic checks run on every registered recycler. Each one rests on a signal the recycler cannot easily fake: ",
        h("b", "electricity, truck travel times, number patterns and certificate flows"), "."),
      h("dl.rk-meta",
        h("div", h("dt", "Scope"), h("dd", `${impact.recyclers} registered recyclers`)),
        h("div", h("dt", "Evidence"), h("dd", `${fmt(impact.n_bills)} e-way bills · ${fmt(impact.n_transfers)} transfers`)),
        h("div", h("dt", "Method"), h("dd", "6 checks: physics, logistics, statistics, graph")),
        h("div", h("dt", "Period"), h("dd", meta.period_long)))));

  // ---------------------------------------------------- intelligence summary
  const leadNum = h("span.rk-lead-n", fmt(impact.unsupported_t));
  const sharePct = impact.unsupported_share * 100;
  const lead = h("div.rk-lead.dark",
    h("div.rk-lead-top", h("span.ref", "§01"), h("span.tl", "Unsupported certificates")),
    h("div.rk-lead-fig", leadNum, h("span.rk-lead-u", "t")),
    h("p.rk-lead-txt", h("b", "of plastic certificates have no physical backing. "),
      "Electricity, waste intake and truck records cannot account for them."),
    h("div.rk-comp", { role: "img", "aria-label": `${pct(impact.unsupported_share, 1)} of ${fmt(impact.total_certified)} t certified` },
      h("div.rk-comp-bar", h("i.bad.grow-x", { style: { width: `${sharePct}%` } }), h("i.ok")),
      h("div.rk-comp-lbl", h("span", h("b.mono", pct(impact.unsupported_share, 1)), " unsupported"),
        h("span.mono", `of ${fmt(impact.total_certified)} t certified`))));

  const ticks = h("div.rk-ticks", { "aria-hidden": "true" },
    recyclers.map((r, i) => h("i" + (r.score >= THRESHOLD ? ".on" : ""), { style: { "--c": BAND_HEX[r.band], "--i": i } })));
  const valueMax = Math.max(300, Math.ceil(impact.value_lakh[1] / 100) * 100);   // ₹3 cr, or more once judges add fraudsters
  const fastest = routes[0];
  const trio = h("div.rk-trio",
    h("div.rk-stat",
      h("div.tl", h("span.ref", "§02"), " Flagged for audit"),
      h("div.rk-stat-v", fmt(impact.flagged), h("span", ` / ${impact.recyclers}`)),
      ticks,
      h("p", h("b", `${impact.critical} critical, ${impact.flagged - impact.critical} high. `), "Every flagged site fails at least one check outright.")),
    h("div.rk-stat",
      h("div.tl", h("span.ref", "§03"), " Certificate value at stake"),
      h("div.rk-stat-v", `₹${fmt(impact.value_lakh[0])}–${fmt(impact.value_lakh[1])}`, h("span", " lakh")),
      h("div.rk-range", h("i.grow-x", { style: { left: `${(impact.value_lakh[0] / valueMax) * 100}%`, width: `${((impact.value_lakh[1] - impact.value_lakh[0]) / valueMax) * 100}%` } }),
        h("span", { style: { left: "0" } }, "₹0"), h("span", { style: { right: "0" } }, `₹${valueMax / 100} cr`)),
      h("p", `At ₹${fmt(meta.price_range[0])}–${fmt(meta.price_range[1])} per tonne of certificate.`)),
    h("div.rk-stat",
      h("div.tl", h("span.ref", "§04"), " Impossible truck trips"),
      h("div.rk-stat-v", fmt(impact.n_impossible), h("span", ` / ${fmt(impact.n_bills)}`)),
      h("div.rk-prop", h("i.grow-x", { style: { width: `${Math.max(1.5, (impact.n_impossible / impact.n_bills) * 100)}%` } })),
      h("p", `E-way bills implying more than ${meta.speed_limit_kmh} km/h door to door. Fastest: `, h("b.mono", `${fmt(fastest.kmh)} km/h`), ".")));
  const summary = h("section.rk-summary", lead, trio);

  // ------------------------------------------------------- distribution
  const readout = h("div.rk-readout");
  const distChart = h("div.rk-dist-chart");
  const byBandT = Object.fromEntries(BANDS.map((b) => [b, recyclers.filter((r) => r.band === b).reduce((a, r) => a + r.t_out, 0)]));
  const flaggedT = flagged.reduce((a, r) => a + r.t_out, 0);
  const conc = h("div.rk-conc",
    h("div.tl", "Certified tonnage by band"),
    h("p.rk-conc-h", h("b", pct(flaggedT / totalOut)), ` of all certificates come from the ${flagged.length} recyclers above the threshold.`),
    h("div.rk-conc-rows", [...BANDS].reverse().map((b, i) => h("div.rk-conc-row",
      h("span.band." + b, BAND_WORD[b]),
      h("span.rk-conc-bar", h("i.grow-x", { style: { width: `${(byBandT[b] / totalOut) * 100}%`, background: BAND_HEX[b], "--i": i + 6 } })),
      h("span.mono", `${fmt(byBandT[b])} t`)))));
  const dist = h("section.rk-dist.dark",
    h("div.rk-dist-head",
      h("div", h("div.rk-lead-top", h("span.ref", "§05"), h("span.tl", "Risk distribution")),
        h("h2.rk-dist-title", `${flagged.length} of ${recyclers.length} recyclers sit above the audit threshold`)),
      h("p.rk-dist-note", "Score = points from every failed check, capped at 100. Each chip is one recycler: select it to inspect, double-click to open its dossier.")),
    h("div.rk-dist-body", distChart, h("div.rk-dist-side", conc, readout)));
  responsive(distChart, (W, animate) => drawDistribution(W, animate, recyclers, state, select));

  // --------------------------------------------------------------- queue
  const counts = Object.fromEntries(BANDS.map((b) => [b, recyclers.filter((r) => r.band === b).length]));
  const seg = h("div.seg", { role: "group", "aria-label": "Filter by risk band" },
    [["ALL", "All", recyclers.length], ...["CRITICAL", "HIGH", "WATCH", "LOW"].map((b) => [b, BAND_WORD[b], counts[b]])].map(([k, label, c]) =>
      h("button", { "aria-pressed": String(k === state.band), onclick: (e) => {
        state.band = k;
        for (const b of seg.children) b.setAttribute("aria-pressed", String(b === e.currentTarget));
        draw();
      } }, label, h("span.c", c))));
  const search = h("input.input", { type: "search", placeholder: "Search name, ID or state", "aria-label": "Search recyclers",
    oninput: (e) => { state.q = e.target.value.trim().toLowerCase(); draw(); } });
  const shown = h("span.rk-count.mono");
  const tbody = h("tbody");
  const sortBtn = (key, label, cls = "") => h("th" + cls, h("button", { "data-key": key, onclick: () => {
    state.dir = state.sort === key ? -state.dir : key === "name" ? 1 : -1;
    state.sort = key;
    draw();
  } }, label, h("span.si")));
  const thead = h("thead", h("tr",
    sortBtn("rank", "No."), sortBtn("name", "Recycler"), sortBtn("score", "Risk score"),
    h("th", "Class"), sortBtn("flags", "Checks"), h("th", "Principal finding"), h("th.r", h("span.sr", "Action"))));
  const table = h("table.tbl.rk-table", thead, tbody);

  const queue = h("section.rk-queue",
    h("div.sec-head", h("span.ref", "§06"), h("h2.h-sec", "Audit queue"),
      h("span.aside", "Ranked by risk score. Open a recycler for its full forensic dossier.")),
    h("div.rk-tools", seg, h("div.search", icon("search"), search), shown),
    h("div.tbl-wrap", table),
    h("div.rk-legend",
      checks.map((c) => h("span", h("i", CHECK_CODE[c.key]), CHECK_NOUN[c.key], h("em.mono", `${c.points}`))),
      h("span.key", h("i.fail", "·"), "failed"), h("span.key", h("i.part", "·"), "partial")));

  function rows() {
    const list = recyclers.filter((r) => (state.band === "ALL" || r.band === state.band) &&
      (!state.q || `${r.name} ${r.id} ${r.state}`.toLowerCase().includes(state.q)));
    const key = { rank: (r) => -r.rank, score: (r) => r.score * 100 - r.rank / 100, name: (r) => r.name, flags: (r) => r.n_flags * 100 + r.score / 10 }[state.sort];
    return list.slice().sort((a, b) => (key(a) > key(b) ? 1 : key(a) < key(b) ? -1 : 0) * state.dir);
  }

  function draw() {
    const list = rows();
    shown.textContent = `${String(list.length).padStart(2, "0")} / ${recyclers.length}`;
    for (const b of thead.querySelectorAll("button")) {
      const on = b.dataset.key === state.sort;
      b.toggleAttribute("data-active", on);
      b.querySelector(".si").replaceChildren(on ? icon(state.dir < 0 ? "arrowDown" : "arrowUp", 11) : "");
    }
    const ordered = (state.sort === "score" || state.sort === "rank") && state.dir < 0;
    const out = [];
    list.forEach((r, i) => {
      if (ordered && i > 0 && list[i - 1].score >= THRESHOLD && r.score < THRESHOLD) out.push(divider(list, i));
      out.push(row(r, i));
    });
    tbody.replaceChildren(...(out.length ? out : [h("tr", h("td.rk-empty", { colspan: 7 },
      "No recyclers match this filter. ", h("button.btn.sm", { onclick: () => { search.value = ""; state.q = ""; seg.children[0].click(); } }, "Clear filters")))]));
  }

  function divider(list, i) {
    return h("tr.rk-div", h("td", { colspan: 7 }, h("div",
      h("span.tl", `Audit threshold · score ${THRESHOLD}`), h("i"), h("span.tl", `${i} above · ${list.length - i} below`))));
  }

  function row(r, i) {
    const open = () => { location.hash = `#/report/${r.id}`; };
    const main = r.reasons[0];
    const quiet = r.score < THRESHOLD;
    return h("tr.rk-row" + (quiet ? ".quiet" : "") + (r.id === state.sel ? ".sel" : ""), { tabindex: 0, "data-id": r.id,
      "aria-label": `${r.name}, risk score ${r.score}, ${BAND_WORD[r.band]}. Open dossier`,
      style: { "--band": BAND_HEX[r.band], "--i": i }, onclick: open, onkeydown: (e) => { if (e.key === "Enter") open(); },
      onpointerenter: () => spotlight(r.id, true), onpointerleave: () => spotlight(r.id, false) },
      h("td.rk-rank.mono", String(r.rank).padStart(2, "0")),
      h("td.rk-who", h("div.name", r.name), h("div.sub2", h("span.mono.rk-id", r.id), r.state)),
      h("td", h("div.rk-score",
        h("span.n", { style: { color: quiet ? null : BAND_HEX[r.band] } }, fmt(r.score)),
        gauge(r, i))),
      h("td", bandTag(r.band)),
      h("td", checkStrip(r, checks)),
      h("td.rk-find", main ? findingText(main.short) : h("span", "No red flags across all six checks")),
      h("td.r", h("a.rk-open", { href: `#/report/${r.id}`, tabindex: -1, onclick: (e) => e.stopPropagation() }, "Dossier", icon("arrowR", 14))));
  }

  function select(id) {
    state.sel = id;
    for (const tr of tbody.querySelectorAll(".rk-row")) tr.classList.toggle("sel", tr.dataset.id === id);
    for (const g of distChart.querySelectorAll(".chip")) g.classList.toggle("sel", g.dataset.id === id);
    drawReadout();
  }

  function drawReadout() {
    const r = store.byId[state.sel];
    const main = r.reasons[0];
    readout.replaceChildren(
      h("div.tl", "Selected recycler"),
      h("div.rk-ro-name", h("span.mono", r.id), r.name),
      h("div.rk-ro-line", h("span.rk-ro-score", { style: { color: BAND_HEX[r.band] } }, fmt(r.score)), bandTag(r.band), checkStrip(r, checks)),
      h("p", main ? main.short : "No red flags across all six checks."),
      h("a.btn.primary.sm", { href: `#/report/${r.id}` }, "Open dossier", icon("arrowR", 13)));
    readout.classList.remove("pop"); void readout.offsetWidth; readout.classList.add("pop");
  }

  view.append(intro, summary, dist, queue);
  reveal([intro, lead, trio, dist, queue]);
  draw();
  drawReadout();
  countUp(leadNum, impact.unsupported_t);
}

/** Emphasise the figures inside a finding so the eye lands on the evidence. */
function findingText(t) {
  const el = h("span");
  el.innerHTML = esc(t).replace(/(?<![&#\w])(\d[\d,./]*(?:\s?(?:t\/month|t|kW|km\/h)\b|%|x\b)?)/g, '<b class="mono">$1</b>');
  return el;
}

function gauge(r, i) {
  return h("span.rk-gauge", { "aria-hidden": "true" },
    h("span.rk-g-zones", BANDS.map((b) => h("i", { style: { flexGrow: ZONES[b][1] - ZONES[b][0], background: BAND_HEX[b] } }))),
    h("span.rk-g-fill.grow-x", { style: { width: `${r.score}%`, background: BAND_HEX[r.band], "--i": i } }),
    h("span.rk-g-mark", { style: { "--x": `${r.score * 1.2}px`, "--i": i } }));
}

export function checkStrip(r, checks) {
  const wrap = h("span.checks", { role: "img", "aria-label": `${r.n_flags} of 6 checks failed` });
  for (const c of checks) {
    const v = r.sev[c.key];
    const cell = h("i" + (v >= 0.999 ? ".fail" : v > 0 ? ".part" : ""), CHECK_CODE[c.key]);
    withTip(cell, () => `<b>${esc(c.label)}</b><br>${v >= 0.999 ? `Failed · +${c.points} points` : v > 0 ? `Partial (${pct(v)} severity) · +${fmt(c.points * v)} points` : "Clear"}`);
    wrap.append(cell);
  }
  return wrap;
}

function spotlight(id, on) {
  for (const el of document.querySelectorAll(`[data-id="${id}"]`)) el.classList.toggle("hl", on);
  document.querySelector(".rk-dist-chart")?.classList.toggle("focus", on);
}

function countUp(el, to) {
  if (reducedMotion()) return;
  const t0 = performance.now() + 180, dur = 1100;
  const step = (now) => {
    const t = Math.max(0, Math.min(1, (now - t0) / dur)), e = 1 - Math.pow(1 - t, 4);
    el.textContent = fmt(to * e);
    if (t < 1) requestAnimationFrame(step);
  };
  el.textContent = "0";
  requestAnimationFrame(step);
}

function drawDistribution(W, animate, recyclers, state, select) {
  const H = 372, m = { l: 18, r: 18, t: 58, b: 56 };
  const axisY = H - m.b;
  const x = (v) => m.l + (v / 100) * (W - m.l - m.r);
  const svg = s("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img",
    "aria-label": "Recyclers placed on a 0 to 100 risk scale with band zones and the audit threshold" });

  for (const b of BANDS) {
    const [a, z] = ZONES[b], n = recyclers.filter((r) => r.band === b).length;
    svg.append(s("rect", { x: x(a), y: 0, width: x(z) - x(a), height: axisY, fill: BAND_HEX[b], opacity: 0.075 }));
    svg.append(s("line", { x1: x(a), x2: x(z) - 3, y1: axisY, y2: axisY, stroke: BAND_HEX[b], "stroke-width": 3 }));
    svg.append(s("text", { x: x(a) + 8, y: 20, "font-size": 10.5, "font-family": "Source Code Pro", "letter-spacing": "0.09em", fill: BAND_HEX[b], "font-weight": 500 }, b));
    svg.append(s("text", { x: x(a) + 8, y: 36, "font-size": 11.5, "font-family": "Red Hat Text", fill: "var(--c-axis)" }, `${n} recycler${n === 1 ? "" : "s"}`));
  }
  for (const v of [0, 10, 30, 60, 100]) {
    svg.append(s("line", { x1: x(v), x2: x(v), y1: axisY, y2: axisY + 6, stroke: "var(--c-axis)" }));
    svg.append(s("text", { x: x(v), y: axisY + 20, "text-anchor": v === 0 ? "start" : v === 100 ? "end" : "middle",
      "font-size": 10.5, "font-family": "Source Code Pro", fill: "var(--c-axis)" }, v));
  }
  svg.append(s("line", { x1: x(THRESHOLD), x2: x(THRESHOLD), y1: 0, y2: axisY + 32, stroke: "var(--c-ink)", "stroke-width": 1, "stroke-dasharray": "3 3", opacity: 0.75 }));
  svg.append(s("text", { x: x(THRESHOLD) + 7, y: axisY + 42, "font-size": 10, "font-family": "Source Code Pro", "letter-spacing": "0.08em", fill: "var(--c-ink)" }, "AUDIT THRESHOLD ≥ 30 →"));

  const CW = 40, CH = 22, GAP = 4;
  const groups = {};
  for (const r of recyclers) (groups[r.score] ||= []).push(r);
  let k = 0;
  for (const [score, list] of Object.entries(groups)) {
    const cx = Math.min(Math.max(x(+score), m.l + CW / 2 + 4), W - m.r - CW / 2);
    const stackTop = axisY - 10 - list.length * (CH + GAP) + GAP;
    svg.append(s("line", { x1: cx, x2: cx, y1: axisY - 10, y2: axisY, stroke: "var(--c-ink)", opacity: 0.4 }));
    list.forEach((r, i) => {
      const y = axisY - 10 - (i + 1) * (CH + GAP) + GAP;
      const g = s("g", { class: "chip" + (r.id === state.sel ? " sel" : ""), "data-id": r.id, tabindex: 0, role: "button",
        "aria-label": `${r.name}, score ${r.score}. Enter to select` ,
        style: `--dx:${(x(0) + CW / 2 + 4 - cx).toFixed(1)}px;animation-delay:${260 + k++ * 45}ms` });
      if (!animate) g.style.animation = "none";
      g.append(s("rect", { x: cx - CW / 2 - 3, y: y - 3, width: CW + 6, height: CH + 6, fill: "none", stroke: "var(--c-ink)", "stroke-width": 1.5, class: "chip-ring" }));
      g.append(s("rect", { x: cx - CW / 2, y, width: CW, height: CH, fill: r.score >= 10 ? BAND_HEX[r.band] : "var(--c-base)", class: "chip-body" }));
      g.append(s("text", { x: cx, y: y + 15, "text-anchor": "middle", "font-size": 11, "font-weight": 500, "font-family": "Source Code Pro",
        fill: r.score >= 10 ? "#0d1b2e" : "var(--c-ink)" }, r.id));
      g.addEventListener("pointermove", (e) => { tip(e, `<b>${esc(r.name)}</b> <span class="mono">${r.id}</span><br>Score ${fmt(r.score)} · ${BAND_WORD[r.band]}<br>${r.reasons[0] ? esc(r.reasons[0].short) : "No red flags"}`); spotlight(r.id, true); });
      g.addEventListener("pointerleave", () => { hideTip(); spotlight(r.id, false); });
      g.addEventListener("click", () => select(r.id));
      g.addEventListener("dblclick", () => { location.hash = `#/report/${r.id}`; });
      g.addEventListener("keydown", (e) => { if (e.key === "Enter") select(r.id); });
      svg.append(g);
    });
    if (+score >= 10) svg.append(s("text", { x: cx, y: stackTop - 9, "text-anchor": "middle", "font-size": 17, "font-weight": 700,
      "font-family": "Red Hat Display", fill: "var(--c-ink)", class: animate ? "fade-in" : "", style: "--i:12" }, score));
  }
  return svg;
}

function exportCsv(recyclers, checks) {
  const head = ["rank", "id", "name", "state", "risk_score", "band", "checks_failed", ...checks.map((c) => `sev_${c.key}`), "main_finding"];
  const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = recyclers.map((r) => [r.rank, r.id, r.name, r.state, r.score, r.band, r.n_flags, ...checks.map((c) => r.sev[c.key]),
    r.reasons[0]?.text ?? ""].map(q).join(","));
  download("epr-forensics-risk-ranking-SIMULATED.csv", [head.join(","), ...lines].join("\n"), "text/csv");
}
