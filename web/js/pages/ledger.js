// Evidence ledger (owner: Balaji): hash-chained record of certificates, meter readings and QR scans. See handoff/ledger.md.
import { h } from "../core.js";

export function render(view) {
  view.append(h("section.page-head", h("div", h("h1.h-page", "Evidence ledger"),
    h("p.lede", "Every certificate, meter reading and QR scan, chained by hashes: ",
      h("b", "nothing can be rewritten or sold twice"), ". Coming in the hackathon build."))));
}
