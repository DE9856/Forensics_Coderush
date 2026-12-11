// Physics check — live calculator: can this electricity connection melt this much plastic?
import { BAND_HEX, bandTag, fmt, h, icon, pct, ratio, reveal, store } from "../core.js";

export function render(view) {
  const { recyclers, meta } = store.data;
  const KWH = meta.kwh_per_kg;
  const peakOf = (r) => Math.max(...r.months.map((m) => m.t));
  const r0 = store.byId.R07 || recyclers[0];
  const st = { kw: r0.load_kw, hours: 720, claim: Math.round(peakOf(r0)), src: r0.id };

  const head = h("section.page-head",
    h("div", h("h1.h-page", "Physics check"),
      h("p.lede", "Melting plastic into pellets takes about ", h("b", `${KWH} kWh per kilogram`),
        ". A recycler's sanctioned electricity load therefore sets a hard ceiling on what it can produce. Change the numbers and watch the verdict.")));

  // ----------------------------------------------------------------- inputs
  const num = (key, label, unit, min, max, step) => {
    const range = h("input", { type: "range", min, max, step, value: st[key], "aria-label": label });
    const box = h("input.input.mono", { type: "number", min, step, value: st[key], "aria-label": `${label} value` });
    const set = (v) => { st[key] = Math.max(0, +v || 0); st.src = null; range.value = st[key]; box.value = st[key]; update(); };
    range.addEventListener("input", (e) => set(e.target.value));
    box.addEventListener("input", (e) => set(e.target.value));
    return { el: h("div.field.ph-field", h("label.lbl", label), h("div.ph-in", range, h("div.ph-box", box, h("span", unit)))), range, box };
  };
  const kw = num("kw", "Sanctioned electricity load", "kW", 10, 1000, 5);
  const hr = num("hours", "Operating hours in the month", "h", 100, 744, 1);
  const cl = num("claim", "Tonnes claimed that month", "t", 0, 1500, 1);
  const srcNote = h("div.ph-src");
  const inputs = h("section.panel.panel-pad.ph-inputs", h("h2.h-sec", "Inputs"), srcNote, kw.el, hr.el, cl.el,
    h("p.ph-note", `${fmt(KWH, 3)} kWh/kg is the specific energy of extrusion and pelletising. 720 h is a full month running 24/7 with no downtime, which is generous to the recycler.`));

  // ------------------------------------------------------------------ steps
  const steps = h("ol.ph-steps");
  const verdict = h("div.ph-verdict");
  // calibrated scale, built once: minor tick every 0.1×, major every 0.5×, the 1× limit drawn hard
  const ticks = [];
  for (let v = 0; v <= 30; v++) ticks.push(h("i" + (v % 5 === 0 ? ".maj" : "") + (v === 10 ? ".lim" : ""), { style: { left: `${(v / 30) * 100}%` } }));
  const fillEl = h("div.ph-fill"), needle = h("div.ph-needle", h("i"));
  const readNum = h("span.ph-read-n"), readSub = h("span.ph-read-s");
  const gauge = h("div.ph-gauge",
    h("div.ph-read", h("span.tl", "Claim ÷ physical ceiling"), h("div", readNum, readSub)),
    h("div.ph-scale", h("div.ph-zone"), fillEl, h("div.ph-ticks", ticks), needle),
    h("div.ph-g-scale", ["0×", "0.5×", "1× LIMIT", "1.5×", "2×", "2.5×", "3×+"].map((t, i) => h("span", { style: { left: `${(i / 6) * 100}%` } }, t))));
  const calc = h("section.panel.dark.ph-calc",
    h("div.panel-head", h("div", h("div.tl", h("span.ref", "PHY-01"), "  Energy balance · extrusion & pelletising"), h("h2.h-sec", "The calculation")),
      h("span.ph-const.mono", `k = ${KWH} kWh/kg`)), steps, gauge, verdict);

  // ------------------------------------------------------------- comparison
  const rows = [...recyclers].sort((a, b) => peakOf(b) / b.limit_month - peakOf(a) / a.limit_month);
  const tbody = h("tbody");
  const cmp = h("section",
    h("div.sec-head", h("h2.h-sec", "All recyclers against their power supply"), h("span.aside", "Peak month claimed, divided by what the sanctioned load allows")),
    h("div.tbl-wrap", h("table.tbl.hover.ph-tbl", h("thead", h("tr", h("th", "Recycler"), h("th.r", "Load"), h("th.r", "Physical limit"),
      h("th.r", "Peak claim"), h("th", "Claim against limit"), h("th", "Verdict"), h("th.r", h("span.sr", "Load into calculator")))), tbody)));
  const maxR = Math.max(...rows.map((r) => peakOf(r) / r.limit_month));
  for (const [i, r] of rows.entries()) {
    const pk = peakOf(r), rr = pk / r.limit_month, bad = rr > 1;
    tbody.append(h("tr", { "data-id": r.id },
      h("td", h("div.name", r.name), h("div.sub2", h("span.mono", r.id), " · ", bandTag(r.band))),
      h("td.r.num", `${fmt(r.load_kw)} kW`), h("td.r.num", `${fmt(r.limit_month)} t`), h("td.r.num" + (bad ? ".neg" : ""), `${fmt(pk)} t`),
      h("td", h("div.ph-bar", h("span.ph-track", h("i.grow-x", { style: { width: `${(rr / maxR) * 100}%`, background: bad ? "var(--critical)" : "var(--accent)", "--i": i } }),
        h("b", { style: { left: `${(1 / maxR) * 100}%` } })), h("span.mono", bad ? ratio(rr) : pct(rr)))),
      h("td", bad ? h("span.ph-v.bad", "Impossible") : h("span.ph-v.ok", "Possible")),
      h("td.r", h("button.btn.sm", { onclick: () => load(r) }, "Load", icon("arrowUp", 13)))));
  }

  function load(r) {
    Object.assign(st, { kw: r.load_kw, hours: 720, claim: Math.round(peakOf(r)), src: r.id });
    for (const [c, k] of [[kw, "kw"], [hr, "hours"], [cl, "claim"]]) { c.range.value = st[k]; c.box.value = st[k]; }
    update();
    for (const tr of tbody.children) tr.classList.toggle("hl", tr.dataset.id === r.id);
    calc.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
  }

  let lastBad = null;
  function update() {
    const kwh = st.kw * st.hours, kg = kwh / KWH, t = kg / 1000, rr = t ? st.claim / t : 0, bad = st.claim > t;
    const r = st.src && store.byId[st.src];
    srcNote.replaceChildren(r ? h("span", "Loaded from ", h("b", r.name), " ", h("span.mono", r.id), " · its peak month") : h("span.muted", "Custom values"));
    steps.replaceChildren(
      step("Energy available", `${fmt(st.kw)} kW × ${fmt(st.hours)} h`, `${fmt(kwh)} kWh`),
      step("Plastic that energy can melt", `${fmt(kwh)} kWh ÷ ${KWH} kWh/kg`, `${fmt(kg)} kg`),
      step("Physical ceiling", `${fmt(kg)} kg ÷ 1,000`, `${fmt(t, 1)} t`),
      step("Compare with the claim", `${fmt(st.claim)} t claimed ÷ ${fmt(t, 1)} t possible`, t ? (bad ? ratio(rr) : pct(rr)) : "—", bad));
    const fill = Math.min(rr, 3) / 3;
    fillEl.style.transform = `scaleX(${fill})`;
    needle.style.transform = `translateX(${fill * 100}%)`;
    gauge.classList.toggle("bad", bad);
    readNum.textContent = t ? `${fmt(rr, rr < 10 ? 2 : 1)}×` : "—";
    readSub.textContent = bad ? ` ${fmt(st.claim - t, 1)} t above what the meter allows` : " within the physical ceiling";
    verdict.className = "ph-verdict " + (bad ? "bad" : "ok");
    verdict.replaceChildren(h("div.ph-v-word", h("span.tl", "Verdict"), bad ? "Impossible" : "Possible"),
      h("p", bad
        ? `A ${fmt(st.kw)} kW connection can melt at most ${fmt(t, 1)} t in ${fmt(st.hours)} hours. Claiming ${fmt(st.claim)} t means ${fmt(st.claim - t, 1)} t of certificates have no plastic behind them.`
        : `${fmt(st.claim)} t is within the ${fmt(t, 1)} t a ${fmt(st.kw)} kW connection can melt. The electricity check passes.`));
    if (lastBad !== null && lastBad !== bad) { verdict.classList.remove("pop"); void verdict.offsetWidth; verdict.classList.add("pop"); }
    lastBad = bad;
  }
  const step = (k, formula, result, bad) => h("li" + (bad ? ".bad" : ""), h("div.ph-s-k", k), h("div.ph-s-f.mono", formula), h("div.ph-s-r.num", result));

  view.append(head, h("div.grid.ph-grid", inputs, calc), cmp);
  reveal([head, inputs, calc, cmp]);
  update();
  for (const tr of tbody.children) tr.classList.toggle("hl", tr.dataset.id === st.src);
}
