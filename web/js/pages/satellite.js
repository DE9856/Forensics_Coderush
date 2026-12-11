// Satellite verification — MOCKUP: yard stockpiles and night-time lights as independent evidence.
import { fmt, h, reveal, store } from "../core.js";
import { lineChart, s } from "../charts.js";
import { mockBanner } from "./qr.js";

// Illustrative values for a conceptual screen (fictional recycler R07).
const YARDS = [
  { label: "March 2025", bales: 46, seed: 3 },
  { label: "March 2026", bales: 18, seed: 11 },
];
const NIGHT = [31, 30, 33, 29, 28, 30, 31, 29, 27, 28, 30, 29]; // radiance index, Apr 25 – Mar 26
const MONTHS = ["Apr 25", "May 25", "Jun 25", "Jul 25", "Aug 25", "Sep 25", "Oct 25", "Nov 25", "Dec 25", "Jan 26", "Feb 26", "Mar 26"];

export function render(view) {
  const r = store.byId.R07 || store.data.recyclers[0];
  const claims = r.months.map((m) => m.t);

  const head = h("section.page-head",
    h("div", h("h1.h-page", "Satellite verification"),
      h("p.lede", "A plant that processes hundreds of tonnes a month needs a yard full of bales and lights that stay on at night. ",
        h("b", "Both are visible from orbit, and neither can be edited by the recycler"), ".")));

  const yards = h("section.panel.dark.st-yards",
    h("div.panel-head", h("div", h("div.tl", h("span.ref", "SAT-01"), "  Optical · object detection · bales"), h("h2.h-sec", `Storage yard · ${r.name}`), h("div.sub2", `Conceptual illustration, not real imagery · `, h("span.mono", `${r.lat.toFixed(2)}°N ${r.lon.toFixed(2)}°E`)))),
    h("div.st-pair", YARDS.map((y, i) => h("figure.st-fig",
      yard(y, i),
      h("figcaption", h("b", y.label), h("span", `${y.bales} bales counted`))))),
    h("div.st-read",
      h("div", h("b.num", "−61%"), h("span", "bales in the yard, March to March")),
      h("div", h("b.num.neg", `${fmt(claims.at(-1))} t`), h("span", "certificates claimed in March 2026 alone")),
      h("div", h("b.num", "~18 t"), h("span", "of feedstock visible on site at roughly 1 t a bale"))));

  const night = h("section.panel.st-night",
    h("div.panel-head", h("div", h("h2.h-sec", "Night-time light over the site"), h("div.sub2", "Monthly radiance index (illustrative). A plant on three shifts should brighten as output grows."))),
    h("div", { style: { padding: "10px 14px 4px" } }, lineChart(MONTHS.map((m, i) => ({ label: m, v: NIGHT[i] })), { height: 200, max: 45, unit: " index", color: "var(--c-accent)", label: "Night light radiance index by month" })),
    h("p.st-note", `Claims stayed between ${fmt(Math.min(...claims))} t and ${fmt(Math.max(...claims))} t a month, several times what the site's power allows, while its light never rose. Flat light alone proves nothing, but alongside the electricity limit it points the same way.`));

  const how = h("section.qr-limits",
    h("h2.h-sec", "How it would work, and its limits"),
    h("ul",
      h("li", h("b", "Sources. "), "Free 10 m optical imagery every five days and monthly night-light composites; paid sub-metre imagery only for flagged sites."),
      h("li", h("b", "Bale counting. "), "An object-detection model counts bales and estimates stockpile area; counts are checked by a person before they are used."),
      h("li", h("b", "Cloud and roofs. "), "Monsoon cloud and covered storage hide stock. Missing images are shown as gaps, never filled in."),
      h("li", h("b", "Supporting evidence only. "), "Satellite signals would raise or lower priority for an inspection. They would not be grounds for action on their own.")));

  view.append(mockBanner("Satellite verification is a proposed extension."), head,
    h("div.grid.cols-2-1", yards, night), how);
  reveal([head, yards, night, how]);
}

function yard({ bales, seed, label }, k) {
  let sd = seed * 9973;
  const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  const W = 320, H = 220;
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", role: "img", "aria-label": `Illustrated top view of the yard with ${bales} bales detected` });
  // false-colour ground, roads and plant roof
  svg.append(s("rect", { width: W, height: H, fill: "#18263a" }));
  for (let i = 0; i < 90; i++) svg.append(s("rect", { x: rnd() * W, y: rnd() * H, width: 1 + rnd() * 3, height: 1 + rnd() * 3, fill: "#22344d", opacity: 0.9 }));
  svg.append(s("rect", { x: 196, y: 18, width: 108, height: 70, fill: "#384a62" }), s("rect", { x: 196, y: 18, width: 108, height: 5, fill: "#4a5d77" }));
  svg.append(s("rect", { x: 0, y: 186, width: W, height: 16, fill: "#2a3a52" }), s("rect", { x: 236, y: 88, width: 16, height: 98, fill: "#2a3a52" }));
  // grid overlay, 20 px = 5 m
  for (let x = 20; x < W; x += 20) svg.append(s("line", { x1: x, x2: x, y1: 0, y2: H, stroke: "#8fb8ea", opacity: 0.06 }));
  for (let y = 20; y < H; y += 20) svg.append(s("line", { x1: 0, x2: W, y1: y, y2: y, stroke: "#8fb8ea", opacity: 0.06 }));
  svg.append(s("rect", { x: 14, y: 14, width: 172, height: 160, fill: "none", stroke: "#e6a23c", "stroke-width": 1, "stroke-dasharray": "4 3", opacity: 0.8 }));
  svg.append(s("text", { x: 18, y: 27, "font-size": 8.5, fill: "#e6a23c", "font-family": "Source Code Pro", "letter-spacing": "0.08em" }, "AOI · BALE YARD"));
  svg.append(s("text", { x: 201, y: 36, "font-size": 8.5, fill: "#c8d1de", "font-family": "Source Code Pro", "letter-spacing": "0.08em" }, "ROOF · PLANT"));
  // bales, each with its detection box
  const cols = 8, bw = 17, bh = 13, gap = 3;
  for (let i = 0; i < bales; i++) {
    const c = i % cols, rr = Math.floor(i / cols);
    const x = 22 + c * (bw + gap) + (rnd() - 0.5) * 2, y = 160 - (rr + 1) * (bh + gap) + (rnd() - 0.5) * 2;
    const g = s("g", { class: "pop", style: `animation-delay:${200 + k * 150 + i * 12}ms;transform-origin:${x + bw / 2}px ${y + bh / 2}px` });
    g.append(s("rect", { x: x + 1.5, y: y + 1.5, width: bw - 3, height: bh - 3, fill: ["#808c99", "#8d97a3", "#9a927e", "#848a92"][Math.floor(rnd() * 4)] }),
      s("rect", { x: x - 0.5, y: y - 0.5, width: bw + 1, height: bh + 1, fill: "none", stroke: "#8fb8ea", "stroke-width": 0.8 }));
    svg.append(g);
  }
  // confidence callout on the top-left detection
  const top = Math.ceil(bales / cols) - 1, ty = 160 - (top + 1) * (bh + gap);
  svg.append(s("rect", { x: 21, y: ty - 13, width: 52, height: 10, fill: "#8fb8ea" }),
    s("text", { x: 24, y: ty - 5.5, "font-size": 7.5, fill: "#0d1b2e", "font-family": "Source Code Pro", "font-weight": 600 }, `BALE 0.9${3 + (seed % 5)}`));
  // HUD: scene id and scale
  svg.append(s("text", { x: W - 8, y: H - 24, "text-anchor": "end", "font-size": 8, fill: "#9db0c9", "font-family": "Source Code Pro" }, `${label.toUpperCase()} · GSD 0.5 m`),
    s("rect", { x: W - 48, y: H - 14, width: 40, height: 3, fill: "#eeeadf" }),
    s("text", { x: W - 52, y: H - 10, "text-anchor": "end", "font-size": 8, fill: "#9db0c9", "font-family": "Source Code Pro" }, "10 m"));
  for (const [x, y, dx, dy] of [[4, 4, 1, 1], [W - 4, 4, -1, 1], [4, H - 4, 1, -1], [W - 4, H - 4, -1, -1]])
    svg.append(s("path", { d: `M${x},${y + dy * 12} V${y} H${x + dx * 12}`, fill: "none", stroke: "#eeeadf", "stroke-width": 1.5 }));
  return svg;
}
