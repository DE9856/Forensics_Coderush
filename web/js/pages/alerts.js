// Alerts (owner: Deepesh): log of email and Telegram alerts sent through n8n. See handoff/alerts-n8n.md.
import { h } from "../core.js";

export function render(view) {
  view.append(h("section.page-head", h("div", h("h1.h-page", "Alerts"),
    h("p.lede", "Email and Telegram alerts sent when a recycler crosses the audit threshold. Under construction."))));
}
