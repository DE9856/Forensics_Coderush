// QR ground truth: live scans from phones (/scan.html), the brand recovery ledger, and a phone link.
// Polls GET /api/qr/scans every 2 s; when its seq changes, refreshes the feeds and reloads the bundle for the ledger.
import { fmt, h, hideTip, loadData, monthShort, pct, reveal, store, tip } from "../core.js";
import { lineChart } from "../charts.js";

// satellite.js still imports this banner from here
export const mockBanner = (what) => h("div.mock-banner", h("b", "MOCKUP · ROADMAP"),
  h("span", ` ${what} Not part of the working prototype. The figures are simulated to show what the screen would look like.`));

const POLL_MS = 2000;
const FEED_MAX = 12;
let stopPrevious = null;    // the router has no unmount hook: each render stops the last one's polling

const hms = (iso) => (iso || "").slice(11, 19);
const hm = (iso) => (iso || "").slice(11, 16);
const kgText = (kg) => (kg >= 100 ? fmt(kg) : String(+kg.toFixed(kg >= 1 ? 1 : 3)));

export function render(view, ctx) {
  if (stopPrevious) stopPrevious();
  let alive = true, timer = 0, lastSeq = -1, seenIds = null, latest = null, lastScans = [];
  const root = h("div.qrl-page");
  const stop = () => { alive = false; clearTimeout(timer); window.removeEventListener("hashchange", onHash); };
  const onHash = () => { if (!/^#\/qr(\/|$)/.test(location.hash)) stop(); };
  window.addEventListener("hashchange", onHash);
  stopPrevious = stop;

  const crumbGroup = document.querySelector(".crumbs .grp");
  if (crumbGroup) crumbGroup.textContent = "Live verification";
  ctx?.setActions?.(h("a.btn.sm", { href: "/api/qr/sheet", target: "_blank", rel: "noopener" }, "Printable QR sheet"));

  // Our own eyebrow: the router would print the nav group ("Roadmap"), but this page is live now. The nav entry stays
  // in the Roadmap group because app.js is shared, so only the eyebrow and the breadcrumb's group word change here.
  const navNo = document.querySelector('a.nav-item[data-page="qr"] .nx')?.textContent || "";
  const head = h("section.page-head",
    h("div", h("div.tl.kicker", navNo ? h("span.ref", navNo) : null, `${navNo ? "  " : ""}Live verification · Field collection`),
      h("h1.h-page", "QR ground truth"),
      h("p.lede", "Since July 2025, plastic packaging must carry a QR code. A waste picker or aggregator scans the pack on a phone, ",
        h("b", "and the brand's recovery ledger updates live"), ", so certificates can be checked against packaging physically seen coming back.")));

  // ------------------------------------------------------------ phone link
  const linkBox = h("div.qrl-link");
  const phone = h("section.qrl-phone.panel",
    h("div.tl", "Scan with a phone"),
    linkBox,
    h("p.qrl-link-foot", "Phone and laptop must be on the same Wi-Fi or hotspot. ",
      h("a", { href: "/api/qr/sheet", target: "_blank", rel: "noopener" }, "Printable demo QR sheet"), "."));

  // ------------------------------------------------------------ live strip + feeds
  const status = h("span.qrl-live", h("i"), "Live");
  const stats = h("div.qrl-stats");
  const feed = h("div.qrl-feed");
  const dupes = h("div.qrl-feed.qrl-dupes");
  const live = h("section.qrl-live-sec",
    h("div.sec-head", h("span.ref", "§A"), h("h2.h-sec", "Live scans"), status,
      h("span.aside", "In memory only: Reset in the app or a server restart clears them")),
    stats,
    h("h3.qrl-h3", "Latest scans"), feed,
    h("h3.qrl-h3.qrl-h3-bad", "Duplicates blocked"), dupes);

  // ------------------------------------------------------------ chain of custody
  const chain = h("ol.qr-chain");
  const chainSec = h("section.qr-chain-sec",
    h("div.sec-head", h("span.ref", "§B"), h("h2.h-sec", "Chain of custody"),
      h("span.aside", "Step 1 is the latest real scan. Steps 2–4 are illustrative: what a full pilot would add")),
    chain);

  // ------------------------------------------------------------ ledger + trend (redrawn after loadData)
  const ledger = h("div");
  const trend = h("div");

  const limits = h("section.qr-limits",
    h("h2.h-sec", "What this would and would not prove"),
    h("ul",
      h("li", h("b", "Proves collection, not recycling. "), "A scan shows the pack reached an aggregator. The recycler's output still needs the physics and meter checks."),
      h("li", h("b", "Coverage will be partial. "), "Informal collection and unlabelled legacy packaging will never be scanned, so a low ratio is a prompt to look, not proof of fraud."),
      h("li", h("b", "Codes can be copied; shop codes aren't unique. "), "Each serialised code counts once: a second scan is refused and listed under Duplicates blocked. Shop packs today carry the same brand URL on every unit, so they are recorded as unserialised: counted, but their uniqueness can't be proven."),
      h("li", h("b", "Needs brand adoption. "), "Brands must print serialised codes and fund the scanning, which is a policy decision, not a technical one.")));

  root.append(head, h("div.grid.qrl-top-grid", phone, live), chainSec, ledger, trend, limits);
  view.append(root);
  reveal([head, phone, live, chainSec, ledger, trend, limits]);

  drawPhoneLink(linkBox, () => alive);
  drawChain();
  drawLedger();
  poll();

  // ------------------------------------------------------------ polling
  async function poll() {
    if (!alive || !root.isConnected) { stop(); return; }   // page left without a hashchange (re-render)
    try {
      const r = await fetch("/api/qr/scans", { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      const d = await r.json();
      if (!alive) return;
      status.classList.remove("off");
      status.lastChild.textContent = "Live";
      if (d.seq !== lastSeq) {
        const first = lastSeq === -1;
        lastSeq = d.seq;
        drawLive(d, first);
        if (!first) { await loadData(); if (alive) drawLedger(); }
      }
    } catch {
      status.classList.add("off");
      status.lastChild.textContent = "Connection lost, retrying";
    }
    if (alive) timer = setTimeout(poll, POLL_MS);
  }

  function drawLive(d, first) {
    const s = d.stats;
    lastScans = d.scans;
    const tile = (n, label, cls = "") => h("div.qrl-stat" + cls, h("b", n), h("span", label));
    stats.replaceChildren(
      tile(fmt(s.count), "scans"),
      tile(`${kgText(s.kg_today)} kg`, "scanned today"),
      tile(fmt(s.unserialised), "unserialised (shop packs)"),
      tile(fmt(s.duplicates), "duplicates blocked", s.duplicates ? ".bad" : ""));

    const ids = new Set(d.scans.map((x) => x.id));
    const isNew = (x) => !first && seenIds && !seenIds.has(x.id);
    seenIds = ids;
    latest = d.scans[0] || null;
    feed.replaceChildren(d.scans.length ? table(
      ["Time", "Brand", "Pack", "Material", "kg", "Aggregator", "Code type"],
      d.scans.slice(0, FEED_MAX).map((x) => h("tr" + (isNew(x) ? ".qrl-new" : ""),
        h("td.mono", hms(x.time)),
        h("td", h("b", x.brand_name), h("span.qrl-id", x.brand_id)),
        h("td", x.product || (x.serialised ? x.serial : "Real shop pack"), x.product ? h("span.qrl-id", x.serial) : null),
        h("td", x.material ? `${x.material}` : "—"),
        h("td.num.mono", kgText(x.kg)),
        h("td", x.aggregator || h("span.muted", "—")),
        h("td", x.serialised ? h("span.qrl-badge.ok", "Serialised") : h("span.qrl-badge.warn", { title: "Uniqueness can't be proven" }, "Unserialised")))))
      : h("p.qrl-empty", "No scans yet. Open the phone link on the left and scan a pack."));
    if (d.scans.length > FEED_MAX) feed.append(h("p.qrl-more", `+ ${d.scans.length - FEED_MAX} earlier scans`));

    const seenDup = dupes.dataset.n ? +dupes.dataset.n : 0;
    dupes.replaceChildren(d.rejected.length ? table(
      ["Time", "Brand", "Code", "Why refused"],
      d.rejected.slice(0, FEED_MAX).map((x, i) => h("tr" + (!first && i < d.rejected.length - seenDup ? ".qrl-new-bad" : ""),
        h("td.mono", hms(x.time)),
        h("td", h("b", x.brand_name), h("span.qrl-id", x.brand_id)),
        h("td.mono.qrl-code", x.serial || x.code),
        h("td", x.kind === "double submit" ? `Same phone sent this shop pack at ${hms(x.first.time)}`
          : `Already scanned at ${hm(x.first.time)}${x.first.aggregator ? ` by ${x.first.aggregator}` : ""}`))))
      : h("p.qrl-empty", "None yet. Scan the same printed code twice to see one here."));
    dupes.dataset.n = d.rejected.length;
    drawChain();
  }

  function table(cols, rows) {
    return h("table.qrl-table", h("thead", h("tr", cols.map((c) => h("th" + (c === "kg" ? ".num" : ""), c)))), h("tbody", rows));
  }

  function drawChain() {
    const s = latest;
    const step = (k, title, ts, sub, illus) => h("li" + (illus ? ".qrl-illus" : ""),
      h("span.qr-ch-n.mono", `0${k + 1}`), h("b", title, illus ? h("span.qrl-badge.illus", "Illustrative") : null), h("span.mono", ts), h("span", sub));
    if (!s) {
      chain.replaceChildren(
        step(0, "Scanned at collection", "waiting for a scan", "The first real scan fills this step."),
        step(1, "Baled and weighed", "—", "Aggregator bales and weighs the material.", true),
        step(2, "Received by recycler", "—", "Weighbridge entry at a registered recycler.", true),
        step(3, "Backs a certificate", "—", "The tonnes back one certificate, counted once.", true));
      return;
    }
    const where = s.lat != null ? `GPS ${s.lat.toFixed(4)}, ${s.lon.toFixed(4)}` : "no GPS fix";
    chain.replaceChildren(
      step(0, "Scanned at collection", `${s.time.slice(0, 10)} ${hm(s.time)}`,
        `${s.aggregator || "Aggregator not given"} · ${where} · ${s.serialised ? `serial ${s.serial}` : "unserialised shop pack"}`),
      step(1, "Baled and weighed", s.time.slice(0, 10), `${kgText(s.kg)} kg of ${s.material_name ? `${s.material} (${s.material_name})` : "plastic"} into a bale`, true),
      step(2, "Received by recycler", "next", "Weighbridge entry at a registered recycler matches the bale", true),
      step(3, "Backs a certificate", "FY 2025–26", `${s.brand_name} · ${kgText(s.kg)} kg counted once, never twice`, true));
  }

  function drawLedger() {
    const { brands } = store.data;
    const focus = (latest && store.brandById[latest.brand_id]) || store.brandById.B05 || brands[0];
    const liveKg = {};
    for (const x of lastScans) liveKg[x.brand_id] = (liveKg[x.brand_id] || 0) + x.kg;
    const maxT = Math.max(...brands.map((x) => x.total));
    ledger.replaceChildren(h("section.qr-cmp",
      h("div.sec-head", h("span.ref", "§C"), h("h2.h-sec", "Recovery ledger"),
        h("span.aside", "Packaging scanned back against certificates claimed, FY 2025–26. History simulated; live scans are added to March 2026.")),
      h("div.qr-rows", [...brands].sort((x, y) => x.qr_scanned / x.total - y.qr_scanned / y.total).map((x, i) => {
        const ratio = x.qr_scanned / x.total;
        const row = h("div.qr-row" + (x.id === focus.id ? ".on" : ""),
          h("div.qr-row-l", h("span.name", x.name), h("span.mono", x.id)),
          h("div.qr-ratio", pct(ratio, 1)),
          h("div.qr-bars",
            h("span.qr-claim", { style: { width: `${(x.total / maxT) * 100}%`, "--i": i } }),
            h("span.qr-scan", { style: { width: `${(x.qr_scanned / maxT) * 100}%`, "--i": i + 2 } })),
          h("div.qr-row-r.mono", `${fmt(x.qr_scanned, 1)} / ${fmt(x.total)} t`,
            liveKg[x.id] ? h("span.qrl-livekg", `+${kgText(liveKg[x.id])} kg live`) : null));
        row.addEventListener("pointermove", (e) => tip(e, `<b>${x.name}</b><br>Certificates ${fmt(x.total)} t<br>Scanned back ${fmt(x.qr_scanned, 3)} t (${pct(ratio, 2)})${liveKg[x.id] ? `<br>Live scans today: ${kgText(liveKg[x.id])} kg` : ""}`));
        row.addEventListener("pointerleave", hideTip);
        return row;
      })),
      h("div.mp-legend", h("span", h("i.qr-k-claim"), "Certificates claimed"), h("span", h("i.qr-k-scan"), "Packaging scanned back"),
        h("span.muted", "One pack weighs grams against thousands of tonnes, so the bars barely move: the live panel above is where scans show."))));

    trend.replaceChildren(h("section.qr-trend",
      h("div.sec-head", h("span.ref", "§D"), h("h2.h-sec", `${focus.name}: tonnes scanned back each month`), h("span.aside", `Against ${fmt(focus.total / 12)} t a month of certificates bought`)),
      h("div", lineChart(focus.qr_months.map((m) => ({ label: monthShort(m.m), v: m.t })),
        { height: 220, max: Math.max(focus.total / 12, ...focus.qr_months.map((m) => m.t)) * 1.05, ref: [0, focus.total / 12], refLabel: "Monthly certificates bought", unit: " t", label: "Tonnes scanned back per month" }))));
  }
}

// ---------------------------------------------------------------- phone link QR
let qrLib = null;
function loadQrLib() {
  if (!qrLib) qrLib = new Promise((ok, bad) => {
    if (typeof window.qrcode === "function") return ok(window.qrcode);
    const s = document.createElement("script");
    s.src = "/js/vendor/qrcode.js";
    s.onload = () => ok(window.qrcode);
    s.onerror = () => { qrLib = null; bad(new Error("could not load /js/vendor/qrcode.js")); };
    document.head.append(s);
  });
  return qrLib;
}

async function drawPhoneLink(box, isAlive) {
  box.replaceChildren(h("p.muted", "Finding this laptop's network address…"));
  let d, make;
  try {
    [d, make] = await Promise.all([fetch("/api/qr/lan").then((r) => r.json()), loadQrLib()]);
  } catch (err) {
    box.replaceChildren(h("p.qrl-warn", `Phone link unavailable: ${err.message}`));
    return;
  }
  if (!isAlive()) return;
  if (!d.addresses.length) {
    box.replaceChildren(h("p.qrl-warn", "No Wi-Fi or LAN address found. Join a Wi-Fi network or a phone hotspot, then reload this page."));
    return;
  }
  const code = h("div.qrl-link-qr"), url = h("a.qrl-link-url.mono", { target: "_blank", rel: "noopener" });
  const draw = (a) => {
    const q = make(0, "M");
    q.addData(a.url, "Byte");
    q.make();
    code.innerHTML = q.createSvgTag({ cellSize: 1, margin: 4, scalable: true, alt: `QR code for ${a.url}` });
    code.classList.toggle("dim", !a.reachable);
    url.href = a.url;
    url.textContent = a.url;
  };
  const pick = d.addresses.length > 1
    ? h("label.qrl-pick", h("span.tl", "Network"), h("select", { onchange: (e) => draw(d.addresses[+e.target.value]) },
        d.addresses.map((a, i) => h("option", { value: i }, `${a.ip}${a.adapter ? ` · ${a.adapter}` : ""}`))))
    : d.addresses[0].adapter   // one address: name its adapter, or show no line at all when the name is unknown
      ? h("div.qrl-pick", h("span.tl", "Network"), h("span.mono", `${d.addresses[0].ip} · ${d.addresses[0].adapter}`))
      : null;
  // replaceChildren() prints a null child as the text "null", so drop the missing ones first
  box.replaceChildren(...[code, url, pick,
    d.listening_all ? null : h("p.qrl-warn", h("b", "Phones can't connect yet. "), "Start with ", h("code", "python server.py --host 0.0.0.0"), " so phones can connect.")]
    .filter(Boolean));
  draw(d.addresses[0]);
}
