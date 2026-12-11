// Judge mode (owner: Aravindh): invent a recycler and watch the six checks score it live. See handoff/judge-mode.md.
// The hints on this page are previews computed in the browser. The verdict always comes from the server,
// which runs the same checks.py code that scored the original 15 recyclers.
import { BAND_HEX, BAND_WORD, CHECK_NOUN, STATUS, bandTag, fmt, h, icon, loadData, pct, reveal, store } from "../core.js";
import { session } from "../auth.js";
import { alertStatus, lastAlertId } from "../alert-status.js";

const PRESETS = [
  { key: "honest", label: "Honest plant", expect: "Low",
    note: "Claims well inside its power supply, enough trucks, normal roads, sales spread over the year.",
    v: { name: "Honest Polymers", city: "Bengaluru", sanctioned_load_kw: 200, monthly_claim_t: 180, trucks_per_month: 12, avg_truck_t: 20,
      truck_origin: "Chennai", truck_hours: 7, invented_weights: false, march_rush: 10, sell_to: [["B01", 60], ["B03", 40]] } },
  { key: "greedy", label: "Greedy overclaimer", expect: "Critical",
    note: "A 150 kW plant claiming 900 t a month, with far too few trucks to supply it.",
    v: { name: "Greedy Granules", city: "Bengaluru", sanctioned_load_kw: 150, monthly_claim_t: 900, trucks_per_month: 10, avg_truck_t: 20,
      truck_origin: "Hubballi", truck_hours: 9, invented_weights: false, march_rush: 10, sell_to: [["B05", 100]] } },
  { key: "teleport", label: "Teleporting trucks", expect: "High",
    note: "Plausible claims, but every truck covers Mumbai → Bengaluru in 3 hours.",
    v: { name: "Warp Speed Plastics", city: "Bengaluru", sanctioned_load_kw: 250, monthly_claim_t: 250, trucks_per_month: 15, avg_truck_t: 22,
      truck_origin: "Mumbai", truck_hours: 3, invented_weights: false, march_rush: 10, sell_to: [["B02", 100]] } },
  { key: "ring", label: "Certificate ring", expect: "High",
    note: "Sells certificates to R12 and R13, who sell them straight back: paper goes round, no plastic moves.",
    v: { name: "Roundabout Recyclers", city: "Mumbai", sanctioned_load_kw: 220, monthly_claim_t: 200, trucks_per_month: 12, avg_truck_t: 20,
      truck_origin: "Pune", truck_hours: 5, invented_weights: false, march_rush: 5, sell_to: [["R12", 40], ["R13", 30], ["B02", 30]] } },
  { key: "shady", label: "Shady Plastics", expect: "Critical",
    note: "Everything at once: the demo script. Overclaims, teleports, rounds its weights, rings with R12 and dumps in March.",
    v: { name: "Shady Plastics", city: "Bengaluru", sanctioned_load_kw: 150, monthly_claim_t: 900, trucks_per_month: 12, avg_truck_t: 50,
      truck_origin: "Mumbai", truck_hours: 3, invented_weights: true, march_rush: 50, sell_to: [["R12", 50], ["B05", 50]] } },
];
const ORIGINAL = (id) => /^R(0\d|1[0-5])$/.test(id);   // R01–R15 come from data/*.csv

const km = (a, b) => {   // haversine, same formula as checks.py
  const R = Math.PI / 180, dLat = (b.lat - a.lat) * R, dLon = (b.lon - a.lon) * R;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * R) * Math.cos(b.lat * R) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(x));
};

export function render(view, ctx) {
  const { meta, cities, brands } = store.data;
  const cityBy = Object.fromEntries(cities.map((c) => [c.name, c]));
  const cityNames = cities.map((c) => c.name).sort();
  const st = { ...structuredClone(PRESETS[0].v), name: "", notify_email: session.user?.email || "", preset: null };   // signed-in user's email (accounts, Deepesh)
  let busy = false;

  const head = h("section.page-head",
    h("div", h("h1.h-page", "Judge mode"),
      h("p.lede", "Invent a recycler: its power supply, the certificates it claims, its truck trips and who it sells to. ",
        h("b", "The same six checks that scored the other recyclers score it live."),
        " Nothing is pre-scripted, so try numbers we didn't expect.")));

  // ----------------------------------------------------------------- presets
  const presetBtns = PRESETS.map((p) => h("button.jm-preset", { type: "button", "aria-pressed": "false", onclick: () => applyPreset(p) },
    h("span.jm-p-name", p.label), h("span.jm-p-exp", `Expect ${p.expect}`)));
  const presetNote = h("p.jm-p-note", "Start from a preset, or fill the form yourself.");
  const presets = h("section.jm-presets", h("div.tl", "Presets"), h("div.jm-p-row", presetBtns), presetNote);

  // -------------------------------------------------------------------- form
  const inputs = {};
  const bind = (key, el, conv = (v) => v) => {
    inputs[key] = el;
    el.addEventListener("input", () => { st[key] = el.type === "checkbox" ? el.checked : conv(el.value); st.preset = null; markPreset(); hints(); });
    return el;
  };
  const numIn = (key, attrs) => bind(key, h("input.input.mono.jm-num", { type: "number", inputmode: "decimal", ...attrs }));
  const select = (key, opts) => bind(key, h("select.input", opts.map(([v, t]) => h("option", { value: v }, t))));
  const field = (label, control, unit, help) => h("div.field.jm-field", h("label", label),
    h("div.jm-ctl", control, unit ? h("span.jm-unit", unit) : null), help ? h("div.jm-help", help) : null);
  const cityOpts = cityNames.map((c) => [c, c]);

  const fName = bind("name", h("input.input", { type: "text", maxlength: 60, placeholder: "e.g. Shady Plastics", autocomplete: "off" }));
  const hintPhys = h("div.jm-help"), hintMass = h("div.jm-help"), hintRoad = h("div.jm-help");

  const sellRows = h("div.jm-sell");
  const sellTotal = h("div.jm-help");
  const buyerOpts = () => [
    ...brands.map((b) => [b.id, `${b.id} · ${b.name} (brand)`]),
    ...store.data.recyclers.filter((r) => ORIGINAL(r.id)).sort((a, b) => a.id.localeCompare(b.id))
      .map((r) => [r.id, `${r.id} · ${r.name} (recycler)`]),
  ];
  function drawSell() {
    sellRows.replaceChildren(...st.sell_to.map((row, i) => {
      const sel = h("select.input", { "aria-label": `Buyer ${i + 1}` }, buyerOpts().map(([v, t]) => h("option", { value: v, selected: v === row[0] }, t)));
      const share = h("input.input.mono.jm-num", { type: "number", min: 0, max: 100, step: 5, value: row[1], "aria-label": `Share to buyer ${i + 1} (%)` });
      sel.addEventListener("change", () => { row[0] = sel.value; st.preset = null; markPreset(); hints(); });
      share.addEventListener("input", () => { row[1] = share.value; st.preset = null; markPreset(); hints(); });
      const del = h("button.btn.ghost.icon-btn.sm", { type: "button", "aria-label": `Remove buyer ${i + 1}`,
        onclick: () => { st.sell_to.splice(i, 1); drawSell(); hints(); } }, icon("x", 14));
      return h("div.jm-sell-row", sel, h("div.jm-ctl", share, h("span.jm-unit", "%")), del);
    }));
  }
  const addBuyer = h("button.btn.sm", { type: "button", onclick: () => {
    const used = new Set(st.sell_to.map((r) => r[0]));
    const next = buyerOpts().find(([v]) => !used.has(v));
    if (next) { st.sell_to.push([next[0], 0]); drawSell(); hints(); }
  } }, icon("arrowR", 13), "Add a buyer");

  const errBox = h("div.jm-error", { role: "alert", hidden: true });
  const scoreBtn = h("button.btn.primary.jm-go", { type: "submit" }, icon("target"), h("span", "Score this recycler"));

  const form = h("form.panel.jm-form", { novalidate: true, onsubmit: (e) => { e.preventDefault(); submit(); } },
    h("fieldset.jm-sec", h("legend.h-sec", h("span.jm-n", "1"), "The plant"),
      h("div.jm-2", field("Recycler name", fName), field("Plant city", select("city", cityOpts))),
      field("Electricity connection (sanctioned load)", numIn("sanctioned_load_kw", { min: 1, step: 10 }), "kW", hintPhys)),
    h("fieldset.jm-sec", h("legend.h-sec", h("span.jm-n", "2"), "What it claims"),
      field("Certificates claimed per month", numIn("monthly_claim_t", { min: 0, step: 10 }), "tonnes", hintMass)),
    h("fieldset.jm-sec", h("legend.h-sec", h("span.jm-n", "3"), "Truck trips bringing in plastic waste"),
      h("div.jm-2", field("Truck trips per month", numIn("trucks_per_month", { min: 0, step: 1 }), "trips"),
        field("Average load per truck", numIn("avg_truck_t", { min: 0.5, step: 1 }), "tonnes")),
      h("div.jm-2", field("Trucks come from", select("truck_origin", cityOpts)),
        field("Hours on the road per trip", numIn("truck_hours", { min: 0.1, step: 0.5 }), "hours")),
      hintRoad,
      h("label.jm-check", bind("invented_weights", h("input", { type: "checkbox" })),
        h("span", "Truck weights look invented ", h("span.muted", "(all within ±20 % of the average instead of naturally spread)")))),
    h("fieldset.jm-sec", h("legend.h-sec", h("span.jm-n", "4"), "Who buys its certificates"),
      h("p.jm-help.jm-flush", "Brands buy certificates to meet their EPR targets. Selling to another recycler means that recycler sells them straight back."),
      sellRows, h("div.jm-sell-foot", addBuyer, sellTotal),
      field("Share of the year's sales made in 15–31 March", numIn("march_rush", { min: 0, max: 100, step: 5 }), "%")),
    h("fieldset.jm-sec", h("legend.h-sec", h("span.jm-n", "5"), "Alerts ", h("span.muted.jm-opt", "optional")),
      field("Your email, for the audit notice if it gets flagged", bind("notify_email", h("input.input", { type: "email", placeholder: "you@example.com", autocomplete: "email" })))),
    h("div.jm-submit", errBox, scoreBtn));

  // ------------------------------------------------------------- hint panel
  const hintList = h("ul.jm-hints");
  const hintPanel = h("section.panel.dark.jm-preview",
    h("div.panel-head", h("div", h("div.tl", h("span.ref", "JDG-01"), "  What the checks will see"), h("h2.h-sec", "Live preview")),
      h("span.jm-pts.mono", "6 checks · score out of 100")),
    hintList,
    h("p.jm-p-foot", "A preview from your numbers. The verdict comes from the server, which runs the real checks on generated truck bills, certificates and transfers."));
  const result = h("section.jm-result", { "aria-live": "polite" });
  const mine = h("section.jm-mine");

  const side = h("div.jm-side", hintPanel, result);
  view.append(head, presets, h("div.grid.jm-grid", form, side), mine);
  reveal([head, presets, form, hintPanel]);

  // ------------------------------------------------------------------ logic
  function fill() {
    for (const [k, el] of Object.entries(inputs)) {
      if (el.type === "checkbox") el.checked = !!st[k]; else el.value = st[k] ?? "";
    }
    drawSell(); hints();
  }
  function markPreset() { presetBtns.forEach((b, i) => b.setAttribute("aria-pressed", String(PRESETS[i].key === st.preset))); }
  function applyPreset(p) {
    Object.assign(st, structuredClone(p.v), { preset: p.key, notify_email: st.notify_email });
    presetNote.replaceChildren(h("b", p.label), ": ", p.note);
    errBox.hidden = true;
    markPreset(); fill();
  }

  const n = (v) => (v === "" || v == null || isNaN(+v) ? null : +v);
  function hints() {
    const kw = n(st.sanctioned_load_kw), claim = n(st.monthly_claim_t), trucks = n(st.trucks_per_month), avg = n(st.avg_truck_t), hrs = n(st.truck_hours);
    const limit = kw > 0 ? (kw * 720) / (meta.kwh_per_kg * 1000) : null;
    const rows = [];
    const row = (check, bad, text, unknown) => rows.push(h("li" + (unknown ? ".unk" : bad ? ".bad" : ".ok"),
      h("span.jm-h-k", CHECK_NOUN[check]), h("span.jm-h-v", unknown ? "—" : bad ? "Will flag" : "Passes"), h("p", text)));

    // physics
    if (limit == null || claim == null) { hintPhys.textContent = "Enter the load and the monthly claim."; row("physics", false, "Needs the electricity load and the monthly claim.", true); }
    else {
      const bad = claim > limit;
      hintPhys.replaceChildren(`A ${fmt(kw)} kW plant can process at most `, h("b", `${fmt(limit)} t/month`), " running 24/7.");
      row("physics", bad, bad ? `${fmt(claim)} t/month is ${fmt(claim / limit, 1)}× what ${fmt(kw)} kW can melt (${fmt(limit)} t).`
        : `${fmt(claim)} t/month is ${pct(claim / limit)} of the ${fmt(limit)} t a ${fmt(kw)} kW supply allows.`);
    }
    // mass balance
    if (claim == null || trucks == null || avg == null) { hintMass.textContent = ""; row("mass_balance", false, "Needs claims, trucks per month and load per truck.", true); }
    else {
      const tin = trucks * avg * 12, allowed = tin * meta.max_yield, out = claim * 12, bad = out > allowed;
      hintMass.replaceChildren("Trucks bring in ", h("b", `${fmt(trucks * avg)} t/month`), `, enough for at most ${fmt(trucks * avg * meta.max_yield)} t of certificates at ${pct(meta.max_yield)} yield.`);
      row("mass_balance", bad, bad ? `Certifies ${fmt(out)} t a year from only ${fmt(tin)} t of waste trucked in.`
        : `${fmt(out)} t a year certified from ${fmt(tin)} t trucked in: the plastic adds up.`);
    }
    // logistics
    const o = cityBy[st.truck_origin], c = cityBy[st.city];
    if (!trucks) { hintRoad.textContent = "No trucks: nothing for the logistics check to test, but nothing comes in either."; row("logistics", false, "No truck trips to check.", true); }
    else if (!o || !c || !(hrs > 0)) { hintRoad.textContent = ""; row("logistics", false, "Needs the origin city and hours on the road.", true); }
    else {
      const dist = km(o, c), speed = dist / hrs, bad = speed > meta.speed_limit_kmh;
      hintRoad.replaceChildren(`${o.name} → ${c.name} is about `, h("b", `${fmt(dist)} km`), dist < 30 ? " (same city)" : "",
        ` · ${fmt(hrs, 1)} h means `, h("b" + (bad ? ".neg" : ""), `${fmt(speed)} km/h`), ` (a loaded truck averages under ${meta.speed_limit_kmh} km/h).`);
      row("logistics", bad, bad ? `${fmt(dist)} km in ${fmt(hrs, 1)} h is ${fmt(speed)} km/h. No loaded truck does that.`
        : `${fmt(dist)} km in ${fmt(hrs, 1)} h is ${fmt(speed)} km/h: a believable trip.`);
    }
    // benford
    const nb = (trucks || 0) * 12;
    if (nb < 50) row("benford", false, `${fmt(nb)} truck bills a year: Benford needs at least 50, so this check stays silent.`);
    else row("benford", !!st.invented_weights, st.invented_weights
      ? `${fmt(nb)} weights all near ${fmt(avg || 0)} t: their first digits won't follow Benford's law.`
      : `${fmt(nb)} naturally spread weights: first digits follow Benford's law.`);
    // circular
    const ringWith = st.sell_to.filter(([to, s]) => to.startsWith("R") && n(s) > 0).map(([to]) => to);
    row("circular", ringWith.length > 0, ringWith.length ? `Sells to ${ringWith.join(" and ")}, who sell back: a closed loop of certificates.`
      : "Sells only to brands: no loop.");
    // deadline
    const rush = n(st.march_rush);
    if (rush == null) row("deadline", false, "Needs the March share.", true);
    else row("deadline", rush > 20, rush > 20 ? `${fmt(rush)} % of sales in the last fortnight of the year (over 20 % flags).`
      : `${fmt(rush)} % of sales in 15–31 March: within the normal range (20 % or less).`);

    hintList.replaceChildren(...rows);
    const total = st.sell_to.reduce((a, [, s]) => a + (n(s) || 0), 0);
    sellTotal.replaceChildren(st.sell_to.length ? h("span" + (Math.abs(total - 100) > 1 ? ".neg" : ""), `Shares add up to ${fmt(total)} %`, Math.abs(total - 100) > 1 ? " (must be 100 %)" : "")
      : h("span.muted", "No buyers: certificates are claimed but never sold."));
  }

  function payload() {
    const val = (k) => (st[k] === "" || st[k] == null ? null : Number(st[k]));
    return {
      name: st.name, city: st.city, sanctioned_load_kw: val("sanctioned_load_kw"), monthly_claim_t: val("monthly_claim_t"),
      trucks_per_month: val("trucks_per_month"), avg_truck_t: val("avg_truck_t"), truck_origin: st.truck_origin,
      truck_hours: val("truck_hours"), invented_weights: !!st.invented_weights,
      march_rush: st.march_rush === "" ? null : Number(st.march_rush) / 100,
      sell_to: st.sell_to.map(([to, s]) => ({ to, share: s === "" ? null : Number(s) / 100 })),
      notify_email: (st.notify_email || "").trim() || null,
    };
  }

  async function submit() {
    if (busy) return;
    busy = true; errBox.hidden = true;
    scoreBtn.disabled = true; scoreBtn.lastChild.textContent = "Running the six checks…";
    try {
      const since = await lastAlertId();
      const res = await fetch("/api/recycler", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload()) });
      const out = await res.json().catch(() => ({ error: `The server answered ${res.status}` }));
      if (!res.ok) throw new Error(out.error || `The server answered ${res.status}`);
      await loadData();
      showResult(out.recycler, out.total);
      if (out.recycler.score >= 30) result.querySelector(".jm-links")?.before(alertStatus(out.recycler.id, since));   // who was alerted (alert-status.js)
      drawMine();
    } catch (err) {
      errBox.replaceChildren(icon("alert", 15), h("span", String(err.message || err)));
      errBox.hidden = false;
    } finally {
      busy = false; scoreBtn.disabled = false; scoreBtn.lastChild.textContent = "Score this recycler";
    }
  }

  function showResult(r, total) {
    const pts = Object.fromEntries(store.data.checks.map((c) => [c.key, c.points]));
    const why = Object.fromEntries(r.reasons.map((x) => [x.check, x]));
    result.replaceChildren(h("div.panel.jm-res", { style: { "--band": BAND_HEX[r.band] } },
      h("div.jm-res-top",
        h("div", h("div.tl", h("span.ref", r.id), `  ${r.name}`),
          h("div.jm-score", h("span.jm-score-n.num", fmt(r.score)), h("span.jm-score-of", "/100"))),
        h("div.jm-res-band", bandTag(r.band), h("div.jm-status", STATUS[r.band]),
          h("div.jm-rank.mono", `Rank ${r.rank} of ${total}`))),
      h("ol.jm-checks", store.data.checks.map((c) => {
        const earned = Math.round(r.sev[c.key] * pts[c.key] * 10) / 10, x = why[c.key];
        return h("li" + (x ? ".bad" : ""),
          h("div.jm-c-head", h("span.jm-c-name", c.label), h("span.jm-c-pts.mono", x ? `+${fmt(earned, Number.isInteger(earned) ? 0 : 1)} of ${c.points}` : `0 of ${c.points}`)),
          h("div.jm-c-bar", h("i.grow-x", { style: { width: `${r.sev[c.key] * 100}%` } })),
          x ? h("p", x.text) : null);
      })),
      h("p.jm-res-sum", r.reasons.length
        ? `${r.reasons.length} of 6 checks failed. ${r.score >= 30 ? "Above the audit threshold of 30: an audit notice is ready." : "Below the audit threshold of 30."}`
        : "No red flags: claims, trucks, weights and sales are consistent with a real recycling plant."),
      h("div.jm-links",
        h("a.btn.primary", { href: `#/report/${r.id}` }, icon("report"), "Open its case file"),
        h("a.btn", { href: "#/ranking" }, icon("ranking"), "See it in the ranking"),
        h("a.btn", { href: "#/map" }, icon("map"), "Map"),
        r.n_flags && r.reasons.some((x) => x.check === "circular") ? h("a.btn", { href: "#/network" }, icon("network"), "Network") : null)));
    reveal([result.firstChild]);
    result.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
  }

  function drawMine() {
    const list = store.data.recyclers.filter((r) => !ORIGINAL(r.id)).sort((a, b) => a.id.localeCompare(b.id));
    if (!list.length) { mine.replaceChildren(); return; }
    mine.replaceChildren(
      h("div.sec-head", h("h2.h-sec", "Recyclers invented in this session"),
        h("span.aside", "Live in memory only. Reset or restart the server to clear them.")),
      h("div.tbl-wrap", h("table.tbl.jm-tbl",
        h("thead", h("tr", h("th", "Recycler"), h("th.r", "Score"), h("th", "Band"), h("th.r", "Rank"), h("th", "Red flags"), h("th.r", h("span.sr", "Actions")))),
        h("tbody", list.map((r) => h("tr",
          h("td", h("div.name", r.name), h("div.sub2", h("span.mono", r.id), " · ", r.state)),
          h("td.r.num", fmt(r.score)), h("td", bandTag(r.band)), h("td.r.num.jm-nowrap", `${r.rank} / ${store.data.recyclers.length}`),
          h("td", r.reasons.length ? r.reasons.map((x) => CHECK_NOUN[x.check]).join(", ") : h("span.muted", "None")),
          h("td.r.jm-acts", h("a.btn.sm", { href: `#/report/${r.id}` }, "Case file"),
            h("button.btn.sm", { type: "button", onclick: (e) => remove(r.id, e.currentTarget) }, icon("x", 13), "Remove"))))))));
  }

  async function remove(id, btn) {
    btn.disabled = true;
    try {
      const res = await fetch(`/api/recycler?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || `The server answered ${res.status}`);
      await loadData();
      if (result.querySelector(".ref")?.textContent === id) result.replaceChildren();
      drawMine();
    } catch (err) {
      btn.disabled = false;
      alert(`Couldn't remove ${id}: ${err.message || err}`);
    }
  }

  ctx?.setActions?.(h("a.btn", { href: "#/ranking" }, icon("ranking"), h("span", "Ranking")));
  fill();
  drawMine();
}
