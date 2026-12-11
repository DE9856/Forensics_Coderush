// Tamper-proof meter — HMAC-signed daily readings, verified by the server.
import { dateShort, fmt, h, icon, ratio, reveal, store } from "../core.js";

const DEVICE = { R07: "MTR-GJ-0731", R01: "MTR-MH-0114" };

export function render(view, ctx) {
  const { meter, meta } = store.data;
  const ids = Object.keys(meter).sort((a, b) => (a === "R07" ? -1 : b === "R07" ? 1 : a.localeCompare(b)));
  const st = { rid: ids[0], rows: [], results: {}, history: [], busy: false };

  const pick = h("div.seg", { role: "group", "aria-label": "Recycler" }, ids.map((id) => h("button", {
    "aria-pressed": String(id === st.rid), onclick: (e) => {
      for (const b of pick.children) b.setAttribute("aria-pressed", String(b === e.currentTarget));
      st.rid = id; st.history = []; reset(true);
    } }, store.byId[id].name, h("span.c", id))));
  ctx.setActions(h("button.btn", { onclick: () => reset(false) }, icon("reset"), h("span", "Reset readings")));

  const head = h("section.page-head",
    h("div", h("h1.h-page", "Tamper-proof meter"),
      h("p.lede", "A sealed meter at the recycler's electricity connection signs every daily reading with a key that never leaves the device. ",
        h("b", "Change a single number and the signature stops matching."), " Try it: edit a reading, or press the tamper button, then verify.")),
    pick);

  const facts = h("section.panel.panel-pad.mt-facts");
  const explain = h("section.mt-explain",
    h("h2.h-sec", "How it works, in plain words"),
    h("ol",
      h("li", h("b", "The meter writes down the day's units. "), "Say 2,047.4 kWh on 2 March."),
      h("li", h("b", "It stamps the note with a secret only it knows. "), "The stamp (an HMAC-SHA256 signature) is a long code made from the recycler ID, the date and the reading together."),
      h("li", h("b", "The regulator re-makes the stamp. "), "If anyone edits the reading afterwards, the stamp they hold no longer fits and the reading is thrown out."),
      h("li", h("b", "Only signed units count. "), `The units that pass are turned into a ceiling of plastic, at ${meta.kwh_per_kg} kWh per kg, and compared with the certificates claimed.`)));

  const tamperBtn = h("button.btn.danger", { onclick: tamper }, icon("edit"), "Tamper with 5 readings");
  const verifyBtn = h("button.btn.primary", { onclick: verify }, icon("shield"), "Verify signatures");
  const status = h("div.mt-status", { role: "status", "aria-live": "polite" });
  const tbody = h("tbody");
  const console_ = h("section.panel.dark.mt-console",
    h("div.panel-head", h("div", h("div.tl", h("span.ref", "SEC-01"), "  Signed ledger · HMAC-SHA256 · read from device"), h("h2.h-sec", "Meter log · March 2026"),
      h("div.sub2", "Each row is one signed daily reading. kWh values are editable.")),
      h("div.mt-btns", tamperBtn, verifyBtn)),
    status,
    h("div.tbl-wrap.mt-scroll", h("table.tbl.mt-tbl", h("thead", h("tr", h("th", "Reading"), h("th", "Date"), h("th.r", "kWh"), h("th", "Signature stored on device"), h("th", "Check"))), tbody)));

  const summary = h("section.panel.mt-sum");
  const historyEl = h("section.panel.mt-hist");

  view.append(head, h("div.grid.cols-3-1", h("div.stack", console_), h("div.stack", summary, facts, historyEl)), explain);
  reveal([head, console_, summary, facts, historyEl, explain]);

  function reset(newRecycler) {
    st.rows = meter[st.rid].readings.map((r) => ({ ...r, orig: r.kwh, edited: false }));
    st.results = {};
    if (!newRecycler) st.history.unshift({ t: new Date(), text: "Readings restored from the device", kind: "info" });
    drawFacts(); drawRows(); verify(true);
  }

  function drawFacts() {
    const r = store.byId[st.rid];
    facts.replaceChildren(h("h2.h-sec", "Device"),
      h("dl.mt-dl",
        h("div", h("dt", "Meter"), h("dd.mono", DEVICE[st.rid] || `MTR-${st.rid}`)),
        h("div", h("dt", "Installed at"), h("dd", `${r.name} · `, h("span.mono", r.id))),
        h("div", h("dt", "Sanctioned load"), h("dd", `${fmt(r.load_kw)} kW`)),
        h("div", h("dt", "Signature"), h("dd", "HMAC-SHA256 over ", h("span.mono", "id|date|kWh"))),
        h("div", h("dt", "Key"), h("dd", "Held in the meter's secure chip (demo key in this prototype)"))));
  }

  function drawRows() {
    tbody.replaceChildren(...st.rows.map((row, i) => {
      const res = st.results[row.id];
      const inp = h("input.input.mono.mt-kwh", { type: "number", step: "0.1", value: row.kwh, "aria-label": `kWh on ${row.date}`,
        oninput: (e) => { row.kwh = +e.target.value; row.edited = Math.abs(row.kwh - row.orig) > 0.04; delete st.results[row.id]; mark(tr, row); drawSummary(); } });
      const tr = h("tr", { "data-id": row.id },
        h("td.mono.sub2", row.id), h("td", dateShort(row.date)), h("td.r", inp),
        h("td.mono.mt-sig", h("span", row.signature.slice(0, 16)), h("span.muted", "…" + row.signature.slice(-6))),
        h("td.mt-check"));
      mark(tr, row, res);
      return tr;
    }));
    drawSummary();
  }

  function mark(tr, row, res = st.results[row.id]) {
    tr.classList.toggle("mt-edited", row.edited);
    tr.classList.toggle("mt-bad", res && !res.valid);
    const cell = tr.querySelector(".mt-check");
    if (!res) cell.replaceChildren(h("span.muted", row.edited ? "Edited · not verified" : "Not verified"));
    else if (res.valid) cell.replaceChildren(h("span.mt-ok", icon("check", 14), "Valid"));
    else cell.replaceChildren(h("span.mt-inv", icon("x", 14), "SIGNATURE INVALID"),
      h("div.mt-exp", "Expected ", h("span.mono", res.expected.slice(0, 10) + "…")));
  }

  function totals() {
    const counted = st.rows.filter((r) => !(st.results[r.id] && !st.results[r.id].valid));
    const kwh = counted.reduce((a, r) => a + r.kwh, 0);
    return { kwh, t: kwh / meta.kwh_per_kg / 1000, excluded: st.rows.length - counted.length,
      verified: st.rows.length && st.rows.every((r) => st.results[r.id]) };
  }

  function drawSummary() {
    const { kwh, t, excluded, verified } = totals();
    const claim = meter[st.rid].claim_march;
    const rr = claim / t, bad = claim > t * 1.0001;
    summary.replaceChildren(
      h("div.panel-head", h("h2.h-sec", "What the signed units allow")),
      h("div.mt-sum-body",
        h("div.mt-big", h("span.num", fmt(t, 0)), h("span.u", "t")),
        h("div.sub2", `Plastic that ${fmt(kwh)} kWh of ${verified ? "verified" : "unverified"} units can melt`),
        h("div.mt-vs",
          h("div", h("span.lbl", "Certificates claimed, March"), h("b.num", `${fmt(claim)} t`)),
          h("div", h("span.lbl", "Claim against signed units"), h("b.num" + (bad ? ".neg" : ""), bad ? ratio(rr) : `${fmt(rr * 100)}%`))),
        excluded ? h("p.mt-excl", icon("alert", 14), h("span", `${excluded} tampered reading${excluded > 1 ? "s" : ""} excluded. Edited units cannot be used to back a certificate.`)) : null,
        h("p.mt-verdict" + (bad ? ".bad" : ".ok"), bad
          ? `Even the meter's own signed readings support only ${fmt(t)} t. ${fmt(claim - t)} t of March certificates are unexplained.`
          : "The signed electricity is enough for the certificates claimed.")));
  }

  function drawHistory() {
    historyEl.replaceChildren(h("div.panel-head", h("h2.h-sec", "Verification history")),
      st.history.length ? h("ol.mt-log", st.history.slice(0, 8).map((x) => h("li." + x.kind,
        h("span.mono", x.t.toLocaleTimeString("en-GB")), h("span", x.text))))
        : h("p.mt-empty", "No verification runs yet."));
  }

  function tamper() {
    // inflate five readings by 45% — what a recycler would do to back a bigger claim
    const picks = [3, 9, 14, 20, 26].filter((i) => i < st.rows.length);
    for (const i of picks) {
      const row = st.rows[i];
      row.kwh = Math.round(row.orig * 1.45 * 10) / 10;
      row.edited = true;
      delete st.results[row.id];
    }
    st.history.unshift({ t: new Date(), text: `${picks.length} readings inflated by 45% after signing`, kind: "warn" });
    drawRows(); drawHistory();
    status.replaceChildren(h("span.mt-pending", icon("edit", 14), `${picks.length} readings edited. Press Verify signatures to check them.`));
  }

  async function verify(silent) {
    if (st.busy) return;
    st.busy = true; verifyBtn.disabled = true;
    status.replaceChildren(h("span.muted", "Checking signatures…"));
    try {
      const res = await fetch("/api/meter/verify", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ readings: st.rows.map((r) => ({ id: r.id, recycler_id: st.rid, date: r.date, kwh: r.kwh, signature: r.signature })) }) });
      if (!res.ok) throw new Error(`server answered ${res.status}`);
      const { results } = await res.json();
      st.results = Object.fromEntries(results.map((x) => [x.id, x]));
      const bad = results.filter((x) => !x.valid).length;
      for (const tr of tbody.children) mark(tr, st.rows.find((r) => r.id === tr.dataset.id));
      drawSummary();
      status.replaceChildren(bad
        ? h("span.mt-inv", icon("alert", 14), `${bad} of ${results.length} signatures invalid. Those readings are excluded.`)
        : h("span.mt-ok", icon("check", 14), `All ${results.length} signatures valid.`));
      if (!silent || st.history.length === 0) st.history.unshift({ t: new Date(), text: bad ? `${bad} of ${results.length} signatures invalid` : `All ${results.length} signatures valid`, kind: bad ? "bad" : "ok" });
      drawHistory();
      if (bad) tbody.querySelector(".mt-bad")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } catch (err) {
      status.replaceChildren(h("span.mt-inv", `Verification failed: ${err.message}`));
    } finally { st.busy = false; verifyBtn.disabled = false; }
  }

  reset(true);
}
