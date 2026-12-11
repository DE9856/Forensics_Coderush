// Evidence ledger (owner: Balaji): hash-chained record of certificate lots, meter readings, QR scans and score changes.
// See handoff/ledger.md. Polls GET /api/ledger?limit=1 every 3 s (and /api/ledger/anchor every 2 s while an anchor
// is pending); stops on hashchange or when the page is no longer in the document.
import { fmt, h, icon, loadData, reveal, store } from "../core.js";

const CHAIN_MS = 3000;
const ANCHOR_MS = 2000;
const PAGE = 50;
const KINDS = { issue: "Issue", transfer: "Sale", meter: "Meter", qr_scan: "QR scan", recycler_added: "Added",
  recycler_removed: "Removed", score: "Score" };
let stopPrevious = null;   // the router has no unmount hook: each render stops the last one's timers

const short = (x, n = 8) => (x ? `${x.slice(0, n)}…` : "–");
const hms = (iso) => (iso || "").slice(11, 19);
const when = (iso) => (iso || "").replace("T", " ").slice(0, 16);
const num = (v) => (v == null ? "–" : String(+(+v).toFixed(3)));

async function api(path, opts) {
  const res = await fetch(path, opts);
  let body = null;
  try { body = await res.json(); } catch { body = { error: res.statusText }; }
  return { status: res.status, body };
}
const post = (path, data) => api(path, { method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify(data || {}) });

function nameOf(id) {
  return store.byId?.[id]?.name || store.brandById?.[id]?.name || id;
}
function who(id) {                     // "R09 Ghost Fleet Recycling", linked to its report or brand page
  if (!id) return "–";
  const href = id.startsWith("B") ? `#/brand/${id}` : id.startsWith("R") ? `#/report/${id}` : null;
  const name = nameOf(id);
  return href ? h("a.lg-who", { href }, h("b", id), name !== id ? ` ${name}` : "") : id;
}

function summary(e) {
  const x = e.data;
  switch (e.kind) {
    case "issue": return [who(x.recycler_id), ` claimed ${num(x.tonnes)} t for ${x.month}`];
    case "transfer": return [who(x.from), ` sold ${num(x.tonnes)} t to `, who(x.to), ` (lot ${x.transfer_id})`,
      x.via === "ledger" ? h("span.lg-via", "ledger sale") : null];
    case "meter": return [who(x.recycler_id), ` meter ${num(x.kwh)} kWh on ${x.date} (signed)`];
    case "qr_scan": return [x.serial ? `Pack ${x.serial}` : "Shop pack", ` scanned back: ${x.material || "plastic"}, ${num(x.kg)} kg (`,
      who(x.brand_id), ")"];
    case "score": return [who(x.recycler_id), ` band: ${(x.from_band || "none")} → ${x.to_band} (score ${fmt(x.score)})`];
    case "recycler_added": return [who(x.recycler_id), ` added in Judge mode (${x.sanctioned_load_kw} kW, ${x.state})`];
    case "recycler_removed": return [who(x.recycler_id), " removed in Judge mode: its entries stay in the chain"];
    default: return JSON.stringify(x);
  }
}

export function render(view, ctx) {
  if (stopPrevious) stopPrevious();
  let alive = true;
  const timers = { chain: 0, anchor: 0 };
  const st = { kind: "", entries: [], length: -1, head: "", verify: null, more: false, anchorPending: false };
  const root = h("div.lg-page");
  const stop = () => { alive = false; clearTimeout(timers.chain); clearTimeout(timers.anchor); window.removeEventListener("hashchange", onHash); };
  const onHash = () => { if (!/^#\/ledger(\/|$)/.test(location.hash)) stop(); };
  window.addEventListener("hashchange", onHash);
  stopPrevious = stop;
  const live = () => alive && root.isConnected;

  // ------------------------------------------------------------ page head
  const head = h("section.page-head", h("div", h("h1.h-page", "Evidence ledger"),
    h("p.lede", "Physics catches the lie; the ledger makes sure it can't be rewritten or sold twice."),
    h("p.lg-intro.muted", "Every certificate lot, meter reading, QR scan and score change is an entry whose hash covers the one before it. ",
      "Change any old entry and the chain breaks at exactly that entry. It proves records weren't changed, not that they were true: that's what the six checks are for.")));

  // ------------------------------------------------------------ head panel + verify
  const lenEl = h("b.lg-big.mono", "–");
  const headEl = h("span.mono.lg-hash", "–");
  const copyBtn = h("button.btn.sm.ghost", { type: "button", onclick: copyHead, title: "Copy the full head hash" }, icon("copy"), h("span", "Copy"));
  const verifyBtn = h("button.btn.primary.lg-verify", { type: "button", onclick: () => runVerify(true) }, icon("check"), h("span", "Verify chain"));
  const banner = h("div.lg-banner", { role: "status", "aria-live": "polite" }, h("span.muted", "Press Verify chain to recompute every hash."));
  const witnessBody = h("tbody");
  const headPanel = h("section.panel.lg-headp",
    h("div.panel-head", h("h2.h-sec", "Chain head"), verifyBtn),
    h("div.panel-pad.lg-stats",
      h("div", h("div.tl", "Entries"), lenEl),
      h("div.lg-headcell", h("div.tl", "Head hash"), h("div.lg-hashrow", headEl, copyBtn))),
    banner,
    h("div.lg-sub", h("div.tl", "Witnesses: copies of the head held outside this server")),
    h("div.tbl-wrap", h("table.tbl.lg-wit", h("thead", h("tr", h("th", "Held by"), h("th", "Recorded"), h("th.r", "Length"), h("th", "Head"), h("th", "Matches"))), witnessBody)));

  // ------------------------------------------------------------ public anchor panel
  const anchorStatus = h("span.lg-astatus");
  const anchorBtn = h("button.btn.primary", { type: "button", onclick: anchorNow }, icon("lock"), h("span", "Anchor current head on Polygon"));
  const anchorInfo = h("div.lg-ainfo");
  const anchorList = h("tbody");
  const anchorPanel = h("section.panel.lg-anchor",
    h("div.panel-head", h("h2.h-sec", "Public anchor"), anchorStatus),
    h("div.panel-pad", anchorInfo, h("div.lg-arow", anchorBtn),
      h("p.lg-honest.muted", "Testnet: the tokens have no money value, but the record is public and we can't change it. ",
        "Only the 32-byte hash is published, no company data.")),
    h("div.tbl-wrap", h("table.tbl.lg-anchors", h("thead", h("tr", h("th", "Anchored"), h("th.r", "Length"), h("th", "Status"), h("th.r", "Block"), h("th", "Transaction"))), anchorList)));

  // ------------------------------------------------------------ tamper demo
  const meterSel = h("select.lg-select", { "aria-label": "Meter reading to edit" }, h("option", "Loading readings…"));
  const valueIn = h("input.input.lg-num", { type: "number", step: "0.1", value: "9000", "aria-label": "New kWh value" });
  const tamperMsg = h("div.lg-msg", { "aria-live": "polite" });
  const tamperPanel = h("section.panel.lg-demo",
    h("div.panel-head", h("h2.h-sec", "Tamper demo"), h("span.lg-demo-tag", "Demo")),
    h("div.panel-pad",
      h("p.lg-note", h("b", "Demo: simulates someone editing the database directly."),
        " Change a signed meter reading without re-hashing, as an insider with database access would."),
      h("label.lg-field", h("span.tl", "Meter reading"), meterSel),
      h("label.lg-field", h("span.tl", "New value (kWh)"), valueIn),
      h("div.lg-btns",
        h("button.btn.danger", { type: "button", onclick: tamper }, icon("edit"), h("span", "Tamper")),
        h("button.btn", { type: "button", onclick: rewrite }, h("span", "Rewrite every hash (insider)")),
        h("button.btn.ghost", { type: "button", onclick: untamper }, h("span", "Undo tamper"))),
      tamperMsg));

  // ------------------------------------------------------------ double-sell demo
  const lotIn = h("input.input.lg-text", { value: "T00001", "aria-label": "Certificate lot id", maxlength: 12 });
  const sellerIn = h("input.input.lg-text", { value: "R09", "aria-label": "Seller id", maxlength: 6 });
  const buyerSel = h("select.lg-select", { "aria-label": "Buyer" },
    (store.data?.brands || []).map((b) => h("option", { value: b.id, selected: b.id === "B01" }, `${b.id} · ${b.name}`)));
  const sellMsg = h("div.lg-msg", { "aria-live": "polite" });
  const lotBox = h("div.lg-lot");
  lotIn.addEventListener("change", () => drawLot());
  const sellPanel = h("section.panel.lg-demo",
    h("div.panel-head", h("h2.h-sec", "Double-sell demo"), h("span.lg-demo-tag", "Demo")),
    h("div.panel-pad",
      h("p.lg-note", "Each ", h("b", "certificate lot"), " (one sale in the data; 1 certificate = 1 t) has one holder at a time. ",
        "Only the current holder can sell it. Try selling lot T00001 again from R09, who sold it to Spicenest Foods in April 2025."),
      h("div.lg-row3",
        h("label.lg-field", h("span.tl", "Certificate lot"), lotIn),
        h("label.lg-field", h("span.tl", "Seller"), sellerIn),
        h("label.lg-field", h("span.tl", "Buyer"), buyerSel)),
      h("div.lg-btns", h("button.btn.primary", { type: "button", onclick: sell }, h("span", "Sell"))),
      sellMsg, lotBox));

  // ------------------------------------------------------------ entries table
  const kindSel = h("select.lg-select", { "aria-label": "Filter by kind", onchange: () => { st.kind = kindSel.value; loadEntries(); } },
    h("option", { value: "" }, "All kinds"), Object.entries(KINDS).map(([k, v]) => h("option", { value: k }, v)));
  const tbody = h("tbody");
  const olderBtn = h("button.btn.sm", { type: "button", onclick: loadOlder }, h("span", "Load older"));
  const entries = h("section.panel.lg-entries",
    h("div.panel-head", h("h2.h-sec", "Entries"), kindSel),
    h("div.tbl-wrap", h("table.tbl.lg-tbl", h("thead", h("tr", h("th.r", "#"), h("th", "Time"), h("th", "Kind"), h("th", "What happened"),
      h("th", "Prev"), h("th", "Hash"))), tbody)),
    h("div.lg-more", olderBtn));

  root.append(head, h("div.grid.lg-top", headPanel, anchorPanel), h("div.grid.lg-demos", tamperPanel, sellPanel), entries);
  view.append(root);
  reveal([head, headPanel, anchorPanel, tamperPanel, sellPanel, entries]);

  // ------------------------------------------------------------ data
  async function loadEntries() {
    const q = new URLSearchParams({ limit: String(PAGE) });
    if (st.kind) q.set("kind", st.kind);
    const { body } = await api(`/api/ledger?${q}`);
    if (!live() || !body.entries) return;
    st.entries = body.entries;
    st.more = body.entries.length === PAGE;
    setHead(body);
    drawEntries();
  }
  async function loadOlder() {
    if (!st.entries.length) return;
    const q = new URLSearchParams({ limit: String(PAGE), before: String(st.entries[st.entries.length - 1].seq) });
    if (st.kind) q.set("kind", st.kind);
    const { body } = await api(`/api/ledger?${q}`);
    if (!live() || !body.entries) return;
    st.entries = st.entries.concat(body.entries);
    st.more = body.entries.length === PAGE;
    drawEntries();
  }
  async function jumpTo(seq) {        // show the entries around seq (all kinds) and scroll to that row
    st.kind = ""; kindSel.value = "";
    const { body } = await api(`/api/ledger?limit=${PAGE}&before=${seq + 6}`);
    if (!live() || !body.entries) return;
    st.entries = body.entries;
    st.more = body.entries.length === PAGE;
    drawEntries();
    tbody.querySelector(`tr[data-seq="${seq}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  async function refreshShown() {     // reload everything already on screen (after a change)
    const q = new URLSearchParams({ limit: String(Math.min(1000, Math.max(PAGE, st.entries.length))) });
    if (st.kind) q.set("kind", st.kind);
    const { body } = await api(`/api/ledger?${q}`);
    if (!live() || !body.entries) return;
    st.entries = body.entries;
    setHead(body);
    drawEntries();
  }
  function setHead(b) {
    st.length = b.length; st.head = b.head;
    lenEl.textContent = fmt(b.length);
    headEl.textContent = b.head ? short(b.head, 16) : "–";
    headEl.title = b.head || "";
  }
  async function copyHead() {
    try { await navigator.clipboard.writeText(st.head); copyBtn.lastChild.textContent = "Copied"; }
    catch { copyBtn.lastChild.textContent = "Select it"; headEl.textContent = st.head; }
    setTimeout(() => { if (copyBtn.isConnected) copyBtn.lastChild.textContent = "Copy"; }, 1500);
  }

  function drawEntries() {
    const v = st.verify;
    const bad = new Set(v?.tampered || []);
    if (v && v.ok === false && v.broken_at != null) bad.add(v.broken_at);
    tbody.replaceChildren(...st.entries.map((e) => h("tr" + (bad.has(e.seq) ? ".lg-bad" : ""), { "data-seq": String(e.seq) },
      h("td.r.mono", String(e.seq)),
      h("td.mono.lg-ts", { title: e.ts }, e.ts.endsWith("T00:00:00") ? e.ts.slice(0, 10) : when(e.ts)),
      h("td", h("span.lg-kind.k-" + e.kind, KINDS[e.kind] || e.kind)),
      h("td.lg-sum", summary(e), bad.has(e.seq) && v?.broken_at === e.seq ? h("span.lg-flag", "chain breaks here") : null),
      h("td.mono.lg-h", { title: e.prev }, e.prev.slice(0, 8)),
      h("td.mono.lg-h", { title: e.hash }, e.hash.slice(0, 8)))));
    if (!st.entries.length) tbody.append(h("tr", h("td.muted", { colspan: 6 }, "No entries of this kind yet.")));
    olderBtn.hidden = !st.more;
  }

  // ------------------------------------------------------------ verify
  async function runVerify(scroll) {
    verifyBtn.disabled = true;
    try {
      const { body } = await api("/api/ledger/verify");
      if (!live()) return;
      st.verify = body;
      drawVerify(body);
      drawEntries();
      if (scroll) banner.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (err) { console.error(err); }
    verifyBtn.disabled = false;
  }
  function drawVerify(v) {
    const lines = [];
    const sig = v.signatures || { checked: 0, failed: [] };
    if (v.ok) {
      lines.push(h("div.lg-line.ok", icon("check"), h("span", h("b", `Intact: ${fmt(v.length)} entries`),
        `, every hash checks out, ${fmt(sig.checked - sig.failed.length)} meter signatures valid`)));
      if (sig.failed.length) lines.push(h("div.lg-line.bad", icon("x"), h("span", h("b", "Meter signature FAILED"),
        ` for entr${sig.failed.length > 1 ? "ies" : "y"} #${sig.failed.join(", #")}: the reading changed after the device signed it.`)));
    } else if (v.broken_at == null) {
      lines.push(h("div.lg-line.bad", icon("x"), h("span", h("b", "Can't verify: "), v.reason)));
    } else {
      lines.push(h("div.lg-line.bad", icon("x"), h("span", h("b", `Broken at entry #${v.broken_at}`), ` (${v.reason})`,
        h("div.lg-ef.mono", `expected ${short(v.expected, 12)}   found ${short(v.found, 12)}`),
        v.signature_ok === false ? h("div.lg-ef", h("b", "meter signature: FAILED")) : null,
        h("button.btn.sm.lg-jump", { type: "button", onclick: () => jumpTo(v.broken_at) }, `Show entry #${v.broken_at} in the table`))));
    }
    for (const w of v.witnesses || []) {
      if (!w.ok) lines.push(h("div.lg-line.bad", icon("alert"), h("span",
        `Head no longer matches the copy held by `, h("b", w.via), ` at ${when(w.at)}: the chain was rewritten.`)));
    }
    banner.replaceChildren(...lines);
    banner.className = "lg-banner " + (v.ok && v.witness_ok && !sig.failed.length ? "is-ok" : "is-bad");
    witnessBody.replaceChildren(...(v.witnesses || []).map((w) => h("tr" + (w.ok ? "" : ".lg-bad"),
      h("td", w.tx ? h("a", { href: w.explorer, target: "_blank", rel: "noopener" }, w.via) : w.via,
        w.tx ? h("div.sub2", w.chain_checked ? "checked on-chain" : "offline: compared with recorded copy") : null),
      h("td.mono", when(w.at)),
      h("td.r.mono", fmt(w.length)),
      h("td.mono", { title: w.head }, short(w.head)),
      h("td", w.ok ? h("span.lg-yes", icon("check", 13), "yes") : h("span.lg-no", icon("x", 13), "no")))));
  }

  // ------------------------------------------------------------ anchor
  async function drawAnchor() {
    const { body: a } = await api("/api/ledger/anchor");
    if (!live()) return;
    const status = a.status;
    st.anchorPending = status === "pending";
    const calm = status === "off" || status === "offline" || status === "ready";
    anchorStatus.className = "lg-astatus s-" + status;
    anchorStatus.replaceChildren(...[st.anchorPending ? h("span.lg-spin", { "aria-hidden": "true" }) : null,
      st.anchorPending ? "waiting for block…" : status === "ready" ? "not anchored yet" : status].filter(Boolean));
    anchorInfo.replaceChildren(h("dl.lg-dl",
      h("dt", "Network"), h("dd", a.network),
      h("dt", "Wallet"), h("dd", a.address ? h("a.mono", { href: a.address_url, target: "_blank", rel: "noopener", title: a.address },
        `${a.address.slice(0, 6)}…${a.address.slice(-4)}`) : h("span.muted", "–")),
      h("dt", "Balance"), h("dd", a.balance_pol == null ? h("span.muted", "–") : `${a.balance_pol.toFixed(4)} test POL`),
      h("dt", "Status"), h("dd", calm && a.reason ? h("span.muted", a.reason) : status === "failed" && a.current?.error
        ? h("span.lg-no", a.current.error) : h("span", status))));
    anchorBtn.disabled = !a.configured || st.anchorPending;
    anchorList.replaceChildren(...(a.anchors || []).slice(0, 5).map((x) => h("tr",
      h("td.mono", when(x.at)), h("td.r.mono", fmt(x.length)),
      h("td", h("span.lg-ast.s-" + x.status, x.status), x.before_reset ? h("div.sub2", "before reset") : null,
        x.error && x.status !== "confirmed" ? h("div.sub2", x.error) : null),
      h("td.r.mono", x.block ? fmt(x.block) : "–"),
      h("td", x.tx ? h("a.mono", { href: x.explorer, target: "_blank", rel: "noopener" }, short(x.tx, 12)) : h("span.muted", "–")))));
    if (!(a.anchors || []).length) anchorList.append(h("tr", h("td.muted", { colspan: 5 }, "No anchors yet.")));
    clearTimeout(timers.anchor);
    if (st.anchorPending && live()) timers.anchor = setTimeout(async () => {
      const was = st.anchorPending;
      await drawAnchor();
      if (was && !st.anchorPending) runVerify(false);   // a confirmed anchor is a new witness
    }, ANCHOR_MS);
  }
  async function anchorNow() {
    anchorBtn.disabled = true;
    const { status, body } = await post("/api/ledger/anchor");
    if (status === 429) anchorStatus.replaceChildren(body.error);
    drawAnchor();
  }

  // ------------------------------------------------------------ tamper demo
  async function loadMeters() {
    const { body } = await api("/api/ledger?kind=meter&limit=200");
    if (!live() || !body.entries) return;
    const list = body.entries.slice().reverse();
    meterSel.replaceChildren(...list.map((e) => h("option", { value: String(e.seq) },
      `#${e.seq} ${e.data.recycler_id} ${e.data.date}: ${num(e.data.kwh)} kWh`)));
  }
  async function afterDemo(msg, ok) {
    tamperMsg.className = "lg-msg " + (ok ? "ok" : "bad");
    tamperMsg.replaceChildren(msg);
    await refreshShown();
    await loadMeters();
    await runVerify(true);
  }
  async function tamper() {
    const seq = +meterSel.value;
    const { status, body } = await post("/api/ledger/tamper", { seq, field: "kwh", value: valueIn.value });
    if (status !== 200) return afterDemo(body.error || "Refused", false);
    const sel = [...meterSel.options].find((o) => o.value === String(seq));
    afterDemo(`Entry #${seq}: kWh changed from ${num(body.original)} to ${num(body.value)}, without re-hashing.`, true);
    if (sel) meterSel.value = String(seq);
  }
  async function rewrite() {
    const { status, body } = await post("/api/ledger/rewrite");
    afterDemo(status === 200 ? `An insider re-hashed ${body.rehashed} entries from #${body.from_seq}: the chain checks out again. The witnesses don't.`
      : body.error || "Refused", status === 200);
  }
  async function untamper() {
    const { status, body } = await post("/api/ledger/untamper");
    afterDemo(status === 200 ? (body.restored ? `Restored ${body.restored} original value${body.restored > 1 ? "s" : ""}.` : "Nothing was tampered with.")
      : body.error || "Refused", status === 200);
  }

  // ------------------------------------------------------------ double-sell demo
  async function drawLot() {
    const id = lotIn.value.trim().toUpperCase();
    if (!id) return lotBox.replaceChildren();
    const { status, body } = await api(`/api/ledger/certificate?id=${encodeURIComponent(id)}`);
    if (!live()) return;
    if (status !== 200) return lotBox.replaceChildren(h("p.muted", body.error || "Unknown lot."));
    lotBox.replaceChildren(
      h("div.lg-holder", h("span.tl", "Current holder"), " ", who(body.holder.id), ` since ${body.holder.since} (entry #${body.holder.seq})`,
        body.void ? h("div.lg-no", `Void: ${body.void.recycler_id} was removed (entry #${body.void.seq})`) : null),
      h("div.sub2", `Certificate lot ${body.id}: ${num(body.tonnes)} t, issued by `, who(body.issued_by.id)),
      h("div.tbl-wrap", h("table.tbl.lg-hist", h("thead", h("tr", h("th.r", "#"), h("th", "Date"), h("th", "Sale"))),
        h("tbody", body.history.map((e) => h("tr", h("td.r.mono", String(e.seq)), h("td.mono", e.data.date),
          h("td", who(e.data.from), " → ", who(e.data.to), e.data.via === "ledger" ? h("span.lg-via", "ledger sale") : null)))))));
  }
  async function sell() {
    const body = { id: lotIn.value.trim().toUpperCase(), from: sellerIn.value.trim().toUpperCase(), to: buyerSel.value };
    const { status, body: r } = await post("/api/ledger/transfer", body);
    sellMsg.className = "lg-msg " + (status === 200 ? "ok" : "bad");
    sellMsg.replaceChildren(status === 200 ? h("span", icon("check", 14), " ", r.message)
      : h("span", icon("x", 14), " ", h("b", status === 409 ? "Refused. " : "Not sold. "), (r.message || r.error || "").replace(/^Refused: /, "")));
    await drawLot();
    await refreshShown();
  }

  // ------------------------------------------------------------ live updates
  async function pollChain() {
    clearTimeout(timers.chain);
    if (!live()) { stop(); return; }
    try {
      const { body } = await api("/api/ledger?limit=1");
      if (body && (body.length !== st.length || body.head !== st.head)) {
        const added = body.length > st.length;
        if (added) await loadData();                // names of judge-made recyclers
        if (!live()) return;
        await refreshShown();
        if (st.verify) await runVerify(false);
        drawLot();
      }
    } catch (err) { console.error(err); }
    if (live()) timers.chain = setTimeout(pollChain, CHAIN_MS);
  }

  (async () => {
    await loadEntries();
    await runVerify(false);
    timers.chain = setTimeout(pollChain, CHAIN_MS);
    loadMeters();
    drawLot();
    drawAnchor();
  })();
}
