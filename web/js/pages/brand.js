// Brand due diligence — how much of a brand's EPR compliance rests on suspect recyclers.
import { BAND_HEX, BAND_WORD, bandTag, fmt, h, hideTip, icon, pct, reveal, store, tip } from "../core.js";

const BANDS = ["CRITICAL", "HIGH", "WATCH", "LOW"];

export function render(view, ctx) {
  const { brands, recyclers } = store.data;
  const b = store.brandById[ctx.arg] || store.brandById.B05 || brands[0];
  ctx.setCrumb(b.name);

  const head = h("section.page-head",
    h("div", h("h1.h-page", "Brand due diligence"),
      h("p.lede", "A brand that buys certificates from a fraudulent recycler has not met its obligation, even if it paid in good faith. ",
        h("b", "This view shows each brand how much of its compliance is exposed"), ", and where it could buy instead.")));

  // ------------------------------------------------------------- brand list
  const sorted = [...brands].sort((a, c) => c.share - a.share);
  const list = h("nav.panel.br-list", { "aria-label": "Brands" },
    h("div.panel-head", h("h2.h-sec", "Brands"), h("span.sub2", "share at risk")),
    sorted.map((x) => h("a.br-item", { href: `#/brand/${x.id}`, "aria-current": x.id === b.id ? "page" : null },
      h("div.br-item-top", h("span.name", x.name), h("span.num" + (x.share >= 0.5 ? ".neg" : ""), pct(x.share))),
      h("span.br-mini", h("i", { style: { width: `${x.share * 100}%` } })),
      h("span.sub2", h("span.mono", x.id), ` · ${fmt(x.total)} t bought`))));

  // ---------------------------------------------------------- exposure hero
  const byBand = Object.fromEntries(BANDS.map((k) => [k, 0]));
  for (const s of b.sources) byBand[store.byId[s.id].band] += s.tonnes;
  const comp = h("div.br-stack", { role: "img", "aria-label": BANDS.map((k) => `${BAND_WORD[k]} ${pct(byBand[k] / b.total)}`).join(", ") },
    BANDS.filter((k) => byBand[k] > 0).map((k, i) => {
      const seg = h("i.grow-x", { style: { flexGrow: byBand[k], background: BAND_HEX[k], "--i": i } });
      seg.addEventListener("pointermove", (e) => tip(e, `<b>${BAND_WORD[k]}-risk recyclers</b><br>${fmt(byBand[k])} t · ${pct(byBand[k] / b.total)}`));
      seg.addEventListener("pointerleave", hideTip);
      return seg;
    }));
  const hero = h("section.panel.dark.br-hero",
    h("div.br-hero-top",
      h("div", h("div.sub2", h("span.mono", b.id), " · FY 2025–26 purchases"), h("h2.br-name", b.name)),
      h("div.br-big", h("span.neg", pct(b.share)), h("span.l", "of certificates come from recyclers rated High or Critical"))),
    comp,
    h("div.br-keys", BANDS.filter((k) => byBand[k] > 0).map((k) => h("span", h("i", { style: { background: BAND_HEX[k] } }), `${BAND_WORD[k]} `, h("b.num", `${fmt(byBand[k])} t`)))),
    h("div.br-facts",
      h("div", h("b.num", `${fmt(b.total)} t`), h("span", "certificates bought")),
      h("div", h("b.num.neg", `${fmt(b.risky)} t`), h("span", "from High or Critical recyclers")),
      h("div", h("b.num", `${b.sources.length}`), h("span", "recyclers supplying"))));

  // ---------------------------------------------------------- sources table
  const maxT = Math.max(...b.sources.map((s) => s.tonnes));
  const srcTbl = h("section",
    h("div.sec-head", h("span.ref", "§B"), h("h2.h-sec", "Where the certificates came from"), h("span.aside", `${b.sources.length} suppliers · click a row for its dossier`)),
    h("div.tbl-wrap", h("table.tbl.hover.br-tbl",
      h("thead", h("tr", h("th", "Supplier"), h("th.r", "Bought"), h("th", "Share of purchases"), h("th.r", withNote("Exposure", "Tonnes from a High or Critical recycler, as a share of everything bought")), h("th", "Principal finding"))),
      h("tbody", b.sources.map((s, i) => {
        const r = store.byId[s.id], risky = r.band === "CRITICAL" || r.band === "HIGH";
        return h("tr" + (risky ? ".br-risky" : ""), { onclick: () => { location.hash = `#/report/${r.id}`; }, style: { cursor: "pointer", "--band": BAND_HEX[r.band] } },
          h("td.br-who", h("div.name", r.name), h("div.sub2", h("span.mono", r.id), ` ${r.state}`, bandTag(r.band))),
          h("td.r.num", `${fmt(s.tonnes)} t`),
          h("td", h("span.br-bar", h("i.grow-x", { style: { width: `${(s.tonnes / maxT) * 100}%`, background: BAND_HEX[r.band], "--i": i } })), h("span.mono.br-pct", pct(s.tonnes / b.total, 1))),
          h("td.r.num" + (risky ? ".neg" : ".muted"), risky ? `+${pct(s.tonnes / b.total, 1)}` : "—"),
          h("td.rk-find.br-find", r.reasons[0]?.short ?? h("span.muted", "No red flags across all six checks")));
      })))));

  // ------------------------------------------------------- safer alternatives
  const alts = recyclers.filter((r) => r.band === "LOW").map((r) => ({ r, room: r.capacity_tpa - r.t_out }))
    .filter((x) => x.room > 0).sort((a, c) => c.room - a.room);
  const need = b.risky;
  let left = need;
  const altTbl = h("section.br-alts",
    h("div.sec-head", h("span.ref", "§C"), h("h2.h-sec", "Safer alternatives"), h("span.aside", `Clear recyclers with unused registered capacity, filled in order to replace ${fmt(need)} t of exposed certificates`)),
    h("ol.br-alt-list", alts.map(({ r, room }) => {
      const take = Math.max(0, Math.min(room, left)); left -= take;
      return h("li",
        h("div", h("a.name", { href: `#/report/${r.id}` }, r.name), h("div.sub2", h("span.mono", r.id), ` · ${r.state}`)),
        h("div.r", h("b.num", `${fmt(room)} t`), h("div.sub2", "headroom")),
        h("div.r", h("b.num" + (take ? "" : ".muted"), take ? `${fmt(take)} t` : "—"), h("div.sub2", "suggested")));
    })),
    h("div.br-alt-foot", left > 0.5
      ? h("span", icon("alert", 14), `Clear capacity covers ${pct((need - left) / need)} of the exposure. The remaining ${fmt(left)} t needs new verified supply.`)
      : h("span.ok", icon("check", 14), "Clear recyclers have enough headroom to replace all exposed certificates.")));

  const main = h("div.stack", hero, srcTbl, altTbl);
  view.append(head, h("div.grid.br-grid", list, main));
  reveal([head, list, hero, srcTbl, altTbl]);
}

const withNote = (label, note) => h("span", { title: note }, label);
