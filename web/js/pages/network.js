// Certificate network — who passes certificates to whom; the circular ring in red.
import { BAND_HEX, BAND_WORD, bandTag, dateShort, esc, fmt, h, hideTip, icon, reveal, store, tip } from "../core.js";
import { responsive, s } from "../charts.js";

export function render(view) {
  const { recyclers, brands, network } = store.data;
  const ring = network.rings[0] || [];
  const ringSet = new Set(ring);
  const ringT = network.edges.filter((e) => e.ring).reduce((a, e) => a + e.tonnes, 0);
  const state = { sel: ring[0] || recyclers[0].id, ringOnly: false, hover: null };

  const head = h("section.page-head",
    h("div", h("h1.h-page", "Certificate network"),
      h("p.lede", "Every arrow is a certificate transfer on the portal. ",
        ring.length ? h("b", `${ring.join(" → ")} → ${ring[0]}`) : "No rings found",
        ring.length ? ` pass ${fmt(ringT)} t of certificates in a closed loop, ${network.ring_transfers.length} times. The same paper is counted again at every hop while no plastic moves.` : "")));

  const toggle = h("div.seg", { role: "group", "aria-label": "Graph filter" },
    [[false, "Whole network"], [true, "Ring only"]].map(([v, l]) => h("button", { "aria-pressed": String(v === state.ringOnly), onclick: (e) => {
      state.ringOnly = v;
      for (const b of toggle.children) b.setAttribute("aria-pressed", String(b === e.currentTarget));
      redraw();
    } }, l)));
  const stage = h("div.nw-stage");
  const legend = h("div.mp-legend",
    h("span", h("i.route"), "Circular trade"), h("span", h("i", { style: { background: "var(--c-edge)", borderRadius: "1px", height: "2px", width: "18px" } }), "Ordinary transfer"),
    ["CRITICAL", "HIGH", "WATCH", "LOW"].map((b) => h("span", h("i", { style: { background: BAND_HEX[b] } }), BAND_WORD[b])),
    h("span", h("i", { style: { background: "#fff", border: "1.5px solid var(--c-axis)", borderRadius: "2px" } }), "Brand"),
    h("span.muted", "Line width: tonnes"));
  const graph = h("section.panel.dark.mp-panel.nw-panel",
    h("div.panel-head", h("div", h("div.tl", h("span.ref", "NET-01"), `  ${network.edges.length} links · ${recyclers.length} recyclers · ${store.data.brands.length} brands`),
      h("h2.h-sec", "Transfers between recyclers and brands")), toggle),
    h("div.mp-frame", stage), legend);
  const side = h("aside.panel.mp-side");

  // ring evidence table
  const ringRows = network.edges.filter((e) => e.ring);
  const ringTbl = h("section",
    h("div.sec-head", h("h2.h-sec", "Evidence: the loop"), h("span.aside", "Transfers inside the ring, summed over the year")),
    h("div.tbl-wrap", h("table.tbl", h("thead", h("tr", h("th", "From"), h("th", "To"), h("th.r", "Transfers"), h("th.r", "Tonnes"), h("th", "What it means"))),
      h("tbody", ringRows.map((e) => h("tr", h("td", nameCell(e.from)), h("td", nameCell(e.to)), h("td.r.num", fmt(e.count)), h("td.r.num.neg", `${fmt(e.tonnes)} t`),
        h("td.mp-why", "Certificates returned to their origin within the ring; no matching truck movement of waste")))))));
  const dumpTbl = h("section",
    h("div.sec-head", h("h2.h-sec", "Where the loop sells to brands"), h("span.aside", "Certificates leaving the ring in the last two weeks of March")),
    h("div.tbl-wrap", h("table.tbl", h("thead", h("tr", h("th", "Date"), h("th", "Seller"), h("th", "Buyer"), h("th.r", "Tonnes"))),
      h("tbody", network.dumps.map((d) => h("tr", h("td.mono", dateShort(d.date)), h("td", nameCell(d.from)), h("td", store.brandById[d.to]?.name ?? d.to), h("td.r.num", `${fmt(d.tonnes)} t`)))))));

  view.append(head, h("div.grid.cols-3-1", graph, side), h("div.grid.cols-1-1.nw-tables", ringTbl, dumpTbl));
  reveal([head, graph, side, ringTbl, dumpTbl]);

  function nameCell(id) {
    const r = store.byId[id];
    return r ? h("div", h("div.name", r.name), h("div.sub2", h("span.mono", r.id))) : id;
  }

  // ----------------------------------------------------------------- layout
  const others = recyclers.filter((r) => !ringSet.has(r.id)).sort((a, b) => a.id.localeCompare(b.id));
  function layout(W, H) {
    const cx = W / 2, cy = H / 2, R = Math.min(W, H);
    const pos = {};
    ring.forEach((id, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / ring.length; pos[id] = [cx + Math.cos(a) * R * 0.17, cy + Math.sin(a) * R * 0.17 + R * 0.03]; });
    others.forEach((r, i) => { const a = -Math.PI / 2 + ((i + 0.5) * 2 * Math.PI) / others.length; pos[r.id] = [cx + Math.cos(a) * Math.min(W * 0.3, R * 0.36), cy + Math.sin(a) * R * 0.35]; });
    brands.forEach((b, i) => { const a = -Math.PI / 2 + ((i + 0.25) * 2 * Math.PI) / brands.length; pos[b.id] = [cx + Math.cos(a) * Math.min(W * 0.5 - 44, R * 0.45), cy + Math.sin(a) * R * 0.44]; });
    return pos;
  }

  let draw;
  function redraw() { stage.replaceChildren(); responsive(stage, draw); }
  draw = (W, animate) => {
    const H = Math.max(460, Math.min(600, W * 0.72));
    const pos = layout(W, H);
    const svg = s("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Graph of certificate transfers" });
    const defs = s("defs");
    for (const [id, c] of [["ar-red", "var(--c-crit)"], ["ar-grey", "var(--c-edge)"]]) {
      defs.append(s("marker", { id, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: id === "ar-red" ? 11 : 7, markerHeight: id === "ar-red" ? 11 : 7, markerUnits: "userSpaceOnUse", orient: "auto-start-reverse" }, s("path", { d: "M0,0 L10,5 L0,10 z", fill: c })));
    }
    svg.append(defs);
    // orbit guides: ring at the centre, recyclers in the middle orbit, brands outside
    const R0 = Math.min(W, H), cx = W / 2, cy = H / 2;
    const guide = s("g", { class: "nw-guides" });
    [[R0 * 0.17 * 1.55, "SUSPECT LOOP"], [R0 * 0.355, "RECYCLERS"], [R0 * 0.445, "BRANDS"]].forEach(([rr, t], i) => {
      const rx = i === 0 ? rr : Math.min(i === 1 ? W * 0.3 : W * 0.5 - 44, rr * (i === 1 ? 1.014 : 1.011));
      guide.append(s("ellipse", { cx, cy: cy + (i === 0 ? R0 * 0.03 : 0), rx, ry: i === 0 ? rr : rr * (i === 1 ? 0.986 : 0.989), fill: "none",
        stroke: i === 0 ? "var(--c-crit)" : "var(--c-grid)", "stroke-dasharray": i === 0 ? "2 5" : null, opacity: i === 0 ? 0.55 : 1 }));
      const ang = i === 1 ? 0.62 : 0.86;
      if (i) guide.append(s("text", { x: cx + rx * Math.cos(ang) + 6, y: cy + rr * Math.sin(ang) + 4, "text-anchor": "start", "font-size": 9, "font-family": "Source Code Pro", "letter-spacing": "0.12em", fill: "var(--c-faint)" }, t));
    });
    if (ring.length) guide.append(s("text", { x: cx, y: cy + R0 * 0.03 - R0 * 0.17 * 1.55 - 8, "text-anchor": "middle", "font-size": 9.5, "font-family": "Source Code Pro",
      "letter-spacing": "0.12em", fill: "var(--c-crit)" }, "SUSPECT LOOP · CASE LINK C-01"));
    svg.append(guide);
    const maxT = Math.max(...network.edges.map((e) => e.tonnes));
    const edges = network.edges.filter((e) => !state.ringOnly || e.ring);
    const nodeR = (id) => (store.byId[id] ? 10 + (ringSet.has(id) ? 4 : 0) : 13);
    const eg = s("g"), ng = s("g");
    const related = (id) => new Set([id, ...network.edges.filter((e) => e.from === id || e.to === id).flatMap((e) => [e.from, e.to])]);
    const focusId = state.hover || null;
    const rel = focusId ? related(focusId) : null;

    edges.forEach((e, i) => {
      const [x1, y1] = pos[e.from] || [], [x2, y2] = pos[e.to] || [];
      if (x1 == null || x2 == null) return;
      const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1;
      const bend = e.ring ? 0.22 : 0.12;
      const mx = (x1 + x2) / 2 - dy * bend, my = (y1 + y2) / 2 + dx * bend;
      const r2 = nodeR(e.to) + 4, r1 = nodeR(e.from) + 2;
      // shorten ends toward control point
      const sx = x1 + ((mx - x1) / Math.hypot(mx - x1, my - y1)) * r1, sy = y1 + ((my - y1) / Math.hypot(mx - x1, my - y1)) * r1;
      const ex = x2 + ((mx - x2) / Math.hypot(mx - x2, my - y2)) * r2, ey = y2 + ((my - y2) / Math.hypot(mx - x2, my - y2)) * r2;
      const d = `M${sx},${sy} Q${mx},${my} ${ex},${ey}`;
      const dim = rel && !(rel.has(e.from) && rel.has(e.to) && (e.from === focusId || e.to === focusId));
      const w = e.ring ? 2.5 + (e.tonnes / maxT) * 3 : 0.7 + (e.tonnes / maxT) * 2.5;
      const p = s("path", { d, fill: "none", stroke: e.ring ? "var(--c-crit)" : "var(--c-edge)", "stroke-width": w, opacity: dim ? 0.06 : e.ring ? 0.95 : rel ? 0.75 : 0.32,
        "marker-end": `url(#${e.ring ? "ar-red" : "ar-grey"})`, class: animate ? "draw" : "", style: `--len:${Math.ceil(L * 1.2)};animation-delay:${(e.ring ? 500 : 150) + i * 8}ms` });
      const hit = s("path", { d, fill: "none", stroke: "transparent", "stroke-width": 10 });
      hit.addEventListener("pointermove", (ev) => tip(ev, `<b>${esc(label(e.from))} → ${esc(label(e.to))}</b><br>${fmt(e.tonnes)} t in ${e.count} transfer${e.count > 1 ? "s" : ""}${e.ring ? '<br><span style="color:#ffb4ac">Part of the circular ring</span>' : ""}`));
      hit.addEventListener("pointerleave", hideTip);
      eg.append(p, hit);
      if (e.ring && !dim) {
        const qx = 0.25 * sx + 0.5 * mx + 0.25 * ex, qy = 0.25 * sy + 0.5 * my + 0.25 * ey;
        const ox = qx - W / 2, oy = qy - (H / 2 + Math.min(W, H) * 0.03), ol = Math.hypot(ox, oy) || 1;
        const tx = qx + (ox / ol) * 26, ty = qy + (oy / ol) * 16;
        eg.append(s("text", { x: tx, y: ty + 4, "text-anchor": "middle", "font-size": 11.5, "font-weight": 600, fill: "var(--c-crit-ink)", "font-family": "Source Code Pro",
          "paint-order": "stroke", stroke: "var(--c-paper)", "stroke-width": 4, class: animate ? "fade-in" : "" }, `${fmt(e.tonnes)} t`));
      }
    });

    const visible = new Set(edges.flatMap((e) => [e.from, e.to]));
    const nodes = [...recyclers.map((r) => r.id), ...brands.map((b) => b.id)].filter((id) => !state.ringOnly || visible.has(id));
    nodes.forEach((id, i) => {
      const [x, y] = pos[id];
      const r = store.byId[id], b = store.brandById[id];
      const dim = rel && !rel.has(id);
      const g = s("g", { class: "mp-dot", tabindex: 0, role: "button", opacity: dim ? 0.25 : 1, "aria-label": label(id) });
      const sel = state.sel === id;
      if (sel) g.append(r ? s("circle", { cx: x, cy: y, r: nodeR(id) + 5, fill: "none", stroke: "var(--c-ink)", "stroke-width": 1.5 })
        : s("rect", { x: x - 18, y: y - 18, width: 36, height: 36, rx: 4, fill: "none", stroke: "var(--c-ink)", "stroke-width": 1.5 }));
      if (r) g.append(s("circle", { cx: x, cy: y, r: nodeR(id), fill: BAND_HEX[r.band], stroke: "var(--c-paper)", "stroke-width": 2,
        class: animate ? "pop" : "", style: `animation-delay:${100 + i * 20}ms;transform-origin:${x}px ${y}px` }));
      else g.append(s("rect", { x: x - 12, y: y - 12, width: 24, height: 24, rx: 3, fill: "var(--c-paper)", stroke: "var(--c-axis)", "stroke-width": 1.5,
        class: animate ? "pop" : "", style: `animation-delay:${100 + i * 20}ms;transform-origin:${x}px ${y}px` }));
      const below = y > H / 2;
      g.append(s("text", { x, y: below ? y + nodeR(id) + 16 : y - nodeR(id) - 8, "text-anchor": "middle", "font-size": r ? 11.5 : 12, "font-weight": ringSet.has(id) ? 700 : 500,
        "font-family": r ? "Source Code Pro" : "Red Hat Text", fill: ringSet.has(id) ? "var(--c-crit-ink)" : "var(--c-ink2)", "paint-order": "stroke", stroke: "var(--c-paper)", "stroke-width": 3 },
        r ? id : b.name.split(" ")[0]));
      g.addEventListener("pointerenter", () => { if (state.hover !== id) { state.hover = id; rerender(); } });
      g.addEventListener("pointermove", (ev) => tip(ev, r ? `<b>${esc(r.name)}</b> <span class="mono">${id}</span><br>${BAND_WORD[r.band]} · score ${r.score}` : `<b>${esc(b.name)}</b><br>Brand · buys ${fmt(b.total)} t`));
      g.addEventListener("pointerleave", () => { hideTip(); state.hover = null; rerender(); });
      g.addEventListener("click", () => { state.sel = id; rerender(); drawSide(); });
      g.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { state.sel = id; rerender(); drawSide(); } });
      ng.append(g);
    });
    svg.append(eg, ng);
    return svg;
  };
  function rerender() {
    const W = stage.clientWidth;
    stage.replaceChildren(draw(W, false));
    stage.classList.add("no-motion");
  }
  const label = (id) => store.byId[id]?.name ?? store.brandById[id]?.name ?? id;

  function drawSide() {
    const id = state.sel, r = store.byId[id], b = store.brandById[id];
    const out = network.edges.filter((e) => e.from === id), inn = network.edges.filter((e) => e.to === id);
    const sum = (l) => l.reduce((a, e) => a + e.tonnes, 0);
    const list = (title, l, key) => l.length ? h("div.mp-own", h("div.lbl", title),
      l.sort((a, c) => c.tonnes - a.tonnes).slice(0, 6).map((e) => h("div.mp-own-row", h("span", label(e[key])), h("span.mono" + (e.ring ? ".neg" : ""), `${fmt(e.tonnes)} t`), h("span.muted", `${e.count}×`)))) : null;
    side.replaceChildren(
      h("div.mp-side-head", h("div.sub2", r ? "Recycler" : "Brand"), h("h2.mp-name", label(id)), h("div.sub2", h("span.mono", id), r ? ` · ${r.state}` : "")),
      r ? h("div.mp-side-score", h("span.n", { style: { color: BAND_HEX[r.band] } }, fmt(r.score)), h("span.muted", "/100"), bandTag(r.band)) : null,
      ringSet.has(id) ? h("p.nw-alert", icon("alert", 15), h("span", "Part of a closed loop. Certificates leave and come back without plastic moving.")) : null,
      h("dl.mp-facts", h("div", h("dt", "Passed on"), h("dd.num", `${fmt(sum(out))} t`)), h("div", h("dt", "Received"), h("dd.num", `${fmt(sum(inn))} t`))),
      list("Sends to", out, "to"), list("Receives from", inn, "from"),
      r ? h("a.btn.mp-open", { href: `#/report/${id}` }, "Open dossier", icon("arrowR", 14)) : h("a.btn.mp-open", { href: `#/brand/${id}` }, "Brand due diligence", icon("arrowR", 14)));
    side.classList.remove("pop"); void side.offsetWidth; side.classList.add("pop");
  }

  responsive(stage, draw);
  drawSide();
}
