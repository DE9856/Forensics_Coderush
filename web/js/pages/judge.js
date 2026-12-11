// Judge mode (owner: Aravindh): invent a recycler and watch the six checks score it live. See handoff/judge-mode.md.
import { h } from "../core.js";

export function render(view) {
  view.append(h("section.page-head", h("div", h("h1.h-page", "Judge mode"),
    h("p.lede", "Invent a recycler and watch the six checks score it live. Under construction."))));
}
