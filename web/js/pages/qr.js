// QR ground truth — MOCKUP of a future data source: packaging scanned back at collection.
import { fmt, h, hideTip, icon, monthShort, pct, reveal, store, tip } from "../core.js";
import { lineChart } from "../charts.js";

export const mockBanner = (what) => h("div.mock-banner", h("b", "MOCKUP · ROADMAP"),
  h("span", ` ${what} Not part of the working prototype. The figures are simulated to show what the screen would look like.`));

const SCANS = [
  { pack: "Spicenest masala pouch, 200 g", code: "QR·B05·MLP·7A41-90C2", mat: "MLP", matLong: "Multilayer plastic", where: "Ward 14 collection centre, Pune", gps: "18.5204°N 73.8567°E",
    t: "2026-03-18 10:42", kg: 42, by: "AG-0217", bale: "BL-0412", rec: "R04", recAt: "2026-03-19 15:10", cert: "C-R04-0917" },
  { pack: "Spicenest masala pouch, 100 g", code: "QR·B05·MLP·7A41-90C9", mat: "MLP", matLong: "Multilayer plastic", where: "Ward 14 collection centre, Pune", gps: "18.5204°N 73.8567°E",
    t: "2026-03-18 10:44", kg: 38, by: "AG-0217", bale: "BL-0412", rec: "R04", recAt: "2026-03-19 15:10", cert: "C-R04-0917" },
  { pack: "Spicenest tea sachet strip", code: "QR·B05·LAM·3F08-11D4", mat: "LAM", matLong: "Laminated film", where: "Material recovery facility, Nashik", gps: "19.9975°N 73.7898°E",
    t: "2026-03-17 16:05", kg: 71, by: "AG-0388", bale: "BL-0377", rec: "R02", recAt: "2026-03-18 09:32", cert: "C-R02-0644" },
];

export function render(view) {
  const { brands } = store.data;
  const b = store.brandById.B05 || brands[0];
  let idx = 0;

  const head = h("section.page-head",
    h("div", h("h1.h-page", "QR ground truth"),
      h("p.lede", "Today a certificate is only paperwork. With a QR code printed on every pack, waste pickers and aggregators scan the plastic as it is collected, ",
        h("b", "so claims can be checked against packaging physically seen coming back"), ".")));

  // ------------------------------------------------------- field device
  const screen = h("div.qr-screen");
  const phone = h("section.qr-phone-wrap",
    h("div.qr-phone", { role: "img", "aria-label": "Mock field collection app on a rugged handheld" },
      h("div.qr-hw", h("i"), h("span.mono", "FC-2 · FIELD UNIT")), screen),
    h("div.qr-phone-ctl",
      h("button.btn.primary.sm", { onclick: () => { idx = (idx + 1) % SCANS.length; drawScreen(); drawChain(); } }, icon("scan", 14), "Next scan"),
      h("span.sub2", "Sample scans for illustration")));
  function drawScreen() {
    const s = SCANS[idx];
    screen.replaceChildren(
      h("div.qr-status.mono", h("span", "GPS ±4 m"), h("span", "SYNC 3 QUEUED"), h("span", "87%")),
      h("div.qr-app-bar", h("b", "Collect"), h("span.mono", `Aggregator ${s.by}`)),
      h("div.qr-view", h("i.c1"), h("i.c2"), h("i.c3"), h("i.c4"), h("div.qr-frame", qrGlyph()), h("div.qr-scanline"),
        h("span.qr-view-l.mono", "DECODED · SERIAL UNIQUE")),
      h("div.qr-card.pop",
        h("div.qr-ok", icon("check", 13), "Recorded · ", h("span.mono", s.t.slice(11))),
        h("div.qr-pack", s.pack),
        h("div.qr-code.mono", s.code),
        h("div.qr-kg", h("div", h("span.tl", "Weighed"), h("b", `${s.kg} kg`)), h("div", h("span.tl", "Material"), h("b", s.mat), h("span", s.matLong))),
        h("dl",
          h("div", h("dt", "Site"), h("dd", s.where)),
          h("div", h("dt", "Fix"), h("dd.mono", s.gps)),
          h("div", h("dt", "Bale"), h("dd.mono", s.bale)))));
  }

  // ------------------------------------------------------ chain of custody
  const chain = h("ol.qr-chain");
  const chainSec = h("section.qr-chain-sec",
    h("div.sec-head", h("span.ref", "§A"), h("h2.h-sec", "Chain of custody"), h("span.aside", "One pack, followed from the street to the certificate it backs")),
    chain);
  function drawChain() {
    const s = SCANS[idx], r = store.byId[s.rec];
    const step = (k, title, ts, sub) => h("li.pop", { style: { "--i": k } }, h("span.qr-ch-n.mono", `0${k + 1}`), h("b", title), h("span.mono", ts), h("span", sub));
    chain.replaceChildren(
      step(0, "Scanned at collection", s.t, `${s.by} · ${s.where}`),
      step(1, "Baled and weighed", s.t.slice(0, 10), `${s.bale} · ${s.kg} kg of ${s.matLong.toLowerCase()}`),
      step(2, "Received by recycler", s.recAt, `${r ? r.name : s.rec} · ${s.rec} · weighbridge match`),
      step(3, "Backs a certificate", "FY 2025–26", `${s.cert} · ${b.name} · ${s.kg} kg counted once`));
  }

  // ------------------------------------------------------- recovery ledger
  const maxT = Math.max(...brands.map((x) => x.total));
  const cmp = h("section.qr-cmp",
    h("div.sec-head", h("span.ref", "§B"), h("h2.h-sec", "Recovery ledger"), h("span.aside", "Packaging scanned back against certificates claimed, FY 2025–26, by brand. Simulated.")),
    h("div.qr-rows", [...brands].sort((x, y) => x.qr_scanned / x.total - y.qr_scanned / y.total).map((x, i) => {
      const ratio = x.qr_scanned / x.total;
      const row = h("div.qr-row" + (x.id === b.id ? ".on" : ""),
        h("div.qr-row-l", h("span.name", x.name), h("span.mono", x.id)),
        h("div.qr-ratio", pct(ratio)),
        h("div.qr-bars",
          h("span.qr-claim.grow-x", { style: { width: `${(x.total / maxT) * 100}%`, "--i": i } }),
          h("span.qr-scan.grow-x", { style: { width: `${(x.qr_scanned / maxT) * 100}%`, "--i": i + 2 } })),
        h("div.qr-row-r.mono", `${fmt(x.qr_scanned)} / ${fmt(x.total)} t`));
      row.addEventListener("pointermove", (e) => tip(e, `<b>${x.name}</b><br>Certificates ${fmt(x.total)} t<br>Scanned back ${fmt(x.qr_scanned)} t (${pct(ratio)})`));
      row.addEventListener("pointerleave", hideTip);
      return row;
    })),
    h("div.mp-legend", h("span", h("i.qr-k-claim"), "Certificates claimed"), h("span", h("i.qr-k-scan"), "Packaging scanned back"),
      h("span.muted", "Sorted by recovery, lowest first")));

  const trend = h("section.qr-trend",
    h("div.sec-head", h("span.ref", "§C"), h("h2.h-sec", `${b.name}: tonnes scanned back each month`), h("span.aside", `Against ${fmt(b.total / 12)} t a month of certificates bought`)),
    h("div", lineChart(b.qr_months.map((m) => ({ label: monthShort(m.m), v: m.t })),
      { height: 220, max: Math.max(b.total / 12, ...b.qr_months.map((m) => m.t)) * 1.05, ref: [0, b.total / 12], refLabel: "Monthly certificates bought", unit: " t", label: "Tonnes scanned back per month" })));

  const limits = h("section.qr-limits",
    h("h2.h-sec", "What this would and would not prove"),
    h("ul",
      h("li", h("b", "Proves collection, not recycling. "), "A scan shows the pack reached an aggregator. The recycler's output still needs the physics and meter checks."),
      h("li", h("b", "Coverage will be partial. "), "Informal collection and unlabelled legacy packaging will never be scanned, so a low ratio is a prompt to look, not proof of fraud."),
      h("li", h("b", "Codes can be copied. "), "Unique serialised codes and duplicate-scan detection are required, or one printed sheet could be scanned many times."),
      h("li", h("b", "Needs brand adoption. "), "Brands must print the codes and fund the scanning, which is a policy decision, not a technical one.")));

  drawScreen();
  drawChain();
  view.append(mockBanner("QR ground truth is a proposed extension."), head,
    h("div.grid.qr-grid", phone, h("div.stack.qr-main", chainSec, cmp, trend)), limits);
  reveal([head, phone, chainSec, cmp, trend, limits]);
}

function qrGlyph() {
  // deterministic decorative QR-like pattern
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const n = 21, c = 6;
  let rects = "";
  const finder = (x, y) => `<rect x="${x * c}" y="${y * c}" width="${7 * c}" height="${7 * c}" fill="#0d1b2e"/><rect x="${(x + 1) * c}" y="${(y + 1) * c}" width="${5 * c}" height="${5 * c}" fill="#fff"/><rect x="${(x + 2) * c}" y="${(y + 2) * c}" width="${3 * c}" height="${3 * c}" fill="#0d1b2e"/>`;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const inF = (x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12);
    if (!inF && rnd() > 0.52) rects += `<rect x="${x * c}" y="${y * c}" width="${c}" height="${c}" fill="#0d1b2e"/>`;
  }
  const t = document.createElement("template");
  t.innerHTML = `<svg viewBox="0 0 ${n * c} ${n * c}" width="120" height="120" aria-hidden="true">${rects}${finder(0, 0)}${finder(14, 0)}${finder(0, 14)}</svg>`;
  return t.content.firstElementChild;
}
