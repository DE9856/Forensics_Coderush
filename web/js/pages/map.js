// Risk map — recyclers on an offline map of India, impossible truck routes in red.
import { BAND_HEX, BAND_WORD, bandTag, esc, fmt, h, hideTip, hours, icon, reducedMotion, reveal, store, tip } from "../core.js";
import { s } from "../charts.js";

const EXTENTS = { focus: [69.4, 8.2, 82.6, 24.6], india: [67.5, 6.2, 97.8, 36.2] };
const merc = (lat) => (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180) / Math.PI;
const P = (lon, lat) => [lon * 10, -merc(lat) * 10];
let geoCache;

export function render(view, ctx) {
  const { recyclers, routes, cities, meta } = store.data;
  const state = { sel: "R09", extent: "focus", hoverRoute: null };

  const head = h("section.page-head",
    h("div", h("h1.h-page", "Risk map"),
      h("p.lede", h("b", `${fmt(routes.reduce((a, r) => a + r.n, 0))} truck trips`),
        ` in the e-way bills could only have happened faster than ${meta.speed_limit_kmh} km/h door to door. The fastest needs `,
        h("b", `${fmt(routes[0].kmh)} km/h`), ".")));

  const extentSeg = h("div.seg", { role: "group", "aria-label": "Map extent" },
    [["focus", "Western & southern India"], ["india", "All India"]].map(([k, l]) =>
      h("button", { "aria-pressed": String(k === state.extent), onclick: (e) => {
        for (const b of extentSeg.children) b.setAttribute("aria-pressed", String(b === e.currentTarget));
        zoomTo(k);
      } }, l)));
  const stage = h("div.mp-stage", { role: "img", "aria-label": "Map of recycler locations and flagged truck routes" });
  const legend = h("div.mp-legend",
    ["CRITICAL", "HIGH", "WATCH", "LOW"].map((b) => h("span", h("i", { style: { background: BAND_HEX[b] } }), BAND_WORD[b])),
    h("span", h("i.route"), "Impossible route"), h("span", h("i.city"), "Waste source city"),
    h("span.muted", "Dot size: tonnes certified"));
  const readout = h("div.mp-hud.mono");
  const mapPanel = h("section.panel.dark.mp-panel",
    h("div.panel-head", h("div", h("div.tl", h("span.ref", "GEO-01"), "  Geospatial layer · e-way bills FY26"), h("h2.h-sec", "Recyclers and flagged routes")), extentSeg),
    h("div.mp-frame", stage, readout), legend);
  const side = h("aside.panel.mp-side");
  const tbody = h("tbody");
  const routeTable = h("section.mp-routes",
    h("div.sec-head", h("h2.h-sec", "Suspicious truck routes"),
      h("span.aside", "Straight-line distance; the real road is longer, so the true speed would be even higher")),
    h("div.tbl-wrap", h("table.tbl.mp-tbl", h("thead", h("tr", h("th", "Origin → destination"), h("th.r", "Distance"),
      h("th", "Recorded journey (fastest bill)"), h("th.r", "Implied speed"), h("th.r", "Trucks"), h("th", "Why it was flagged"))), tbody)));

  view.append(head, h("div.grid.cols-3-1", mapPanel, side), routeTable);
  reveal([head, mapPanel, side, routeTable]);

  // ----------------------------------------------------------- map drawing
  let cur = [...EXTENTS.focus], svg, W = 0, H = 0, layers;
  const maxKmh = Math.max(...routes.map((r) => r.kmh));

  function frame(ext) {
    const [x0, y1] = P(ext[0], ext[1]), [x1, y0] = P(ext[2], ext[3]);
    const k = Math.min(W / (x1 - x0), H / (y1 - y0));
    return { k, tx: (W - (x1 - x0) * k) / 2 - x0 * k, ty: (H - (y1 - y0) * k) / 2 - y0 * k };
  }
  const px = (f, lon, lat) => { const [X, Y] = P(lon, lat); return [X * f.k + f.tx, Y * f.k + f.ty]; };

  function build(first) {
    W = stage.clientWidth; H = Math.max(420, Math.min(620, W * 0.78));
    svg = s("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}` });
    svg.append(s("rect", { width: W, height: H, fill: "var(--c-sea)" }));
    const land = s("g");
    for (const c of geoCache.shapes) {
      land.append(s("path", { d: c.d, fill: c.name === "India" ? "var(--c-paper)" : "var(--c-land2)", stroke: c.name === "India" ? "var(--c-border)" : "var(--c-border2)",
        "stroke-width": c.name === "India" ? 1.1 : 0.8, "vector-effect": "non-scaling-stroke", "stroke-linejoin": "round" }));
    }
    layers = { land, over: s("g") };
    svg.append(land, layers.over);
    stage.replaceChildren(svg);
    place(frame(cur), first && !reducedMotion());
  }

  function place(f, animate) {
    layers.land.setAttribute("transform", `translate(${f.tx} ${f.ty}) scale(${f.k})`);
    const g = layers.over;
    g.replaceChildren();
    graticule(f, g);
    const spot = spread(f);
    // cities: label on the left unless a recycler marker sits there, then right, below or above
    const dots = Object.values(spot);
    const cityBoxes = [];
    // sample points along every route curve, with the line's half-width, so labels can keep off them
    const routePts = [];
    for (const r of routes) {
      const [ax, ay] = px(f, r.olon, r.olat), [bx, by] = spot[r.recycler] ? [spot[r.recycler].x, spot[r.recycler].y] : px(f, r.lon, r.lat);
      const cx = (ax + bx) / 2 - (by - ay) * 0.14, cy = (ay + by) / 2 + (bx - ax) * 0.14;
      const hw = (1.25 + r.n / 7) / 2 + 1.5;
      for (let k = 0; k <= 60; k++) {
        const t = k / 60, u = 1 - t;
        routePts.push([u * u * ax + 2 * u * t * cx + t * t * bx, u * u * ay + 2 * u * t * cy + t * t * by, hw]);
      }
    }
    const onRoute = (b) => routePts.some(([x, y, hw]) => x > b[0] - hw && x < b[2] + hw && y > b[1] - hw && y < b[3] + hw);
    const inside = (b) => b[0] >= 4 && b[1] >= 4 && b[2] <= W - 4 && b[3] <= H - 4;
    const overlaps = (b, list) => list.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
    const dotBoxes = dots.map((p) => [p.x - p.rad - 1, p.y - p.rad - 1, p.x + p.rad + 1, p.y + p.rad + 1]);
    const taken = [...dotBoxes];
    // recycler IDs: highest risk placed first; positions round the marker, nearest first
    const recLabels = {};
    const LW = 26;
    for (const r of [...recyclers].sort((a, b) => b.score - a.score)) {
      if (!(r.score >= 10 || state.sel === r.id)) continue;
      const { x, y, rad } = spot[r.id];
      const opts = [];
      for (const d of [4, 10, 18, 28]) opts.push(
        [x + rad + d, y - rad + 2, "start"], [x - rad - d, y - rad + 2, "end"],
        [x + rad + d, y + rad + 10, "start"], [x - rad - d, y + rad + 10, "end"],
        [x + rad + d, y + 4, "start"], [x - rad - d, y + 4, "end"],
        [x, y - rad - d, "middle"], [x, y + rad + d + 10, "middle"]);
      const boxOf = ([lx, ly, a]) => a === "start" ? [lx - 1, ly - 12, lx + LW + 2, ly + 4] : a === "end" ? [lx - LW - 2, ly - 12, lx + 1, ly + 4] : [lx - LW / 2 - 2, ly - 12, lx + LW / 2 + 2, ly + 4];
      const ok = (o, strict) => { const b = boxOf(o); return inside(b) && !overlaps(b, taken) && (!strict || !onRoute(b)); };
      const pick = opts.find((o) => ok(o, true)) || opts.find((o) => ok(o, false)) || (state.sel === r.id ? opts[0] : null);
      if (pick) { recLabels[r.id] = pick; taken.push(boxOf(pick)); }
    }
    for (const c of cities) {
      const [x, y] = px(f, c.lon, c.lat);
      const t = s("text", { "font-size": 11.5, fill: "var(--c-axis)", "font-family": "Red Hat Text", "paint-order": "stroke", stroke: "var(--c-paper)", "stroke-width": 3 }, c.name);
      g.append(s("rect", { x: x - 3, y: y - 3, width: 6, height: 6, fill: "var(--c-axis)" }), t);
      const w = t.getComputedTextLength() || c.name.length * 6.5;
      const opts = [];
      for (const d of [7, 15, 24, 34]) opts.push([x - d, y + 4, "end"], [x + d, y + 4, "start"]);
      for (const d of [16, 26, 36]) opts.push([x, y + d + 4, "middle"], [x, y - d + 4, "middle"]);
      const boxOf = ([lx, ly, a]) => a === "end" ? [lx - w - 2, ly - 12, lx + 1, ly + 5] : a === "start" ? [lx - 1, ly - 12, lx + w + 2, ly + 5] : [lx - w / 2 - 2, ly - 12, lx + w / 2 + 2, ly + 5];
      const clear = (b) => inside(b) && !overlaps(b, taken) && !overlaps(b, cityBoxes) && !onRoute(b);
      const pick = opts.find((o) => clear(boxOf(o)));
      if (pick) {
        cityBoxes.push(boxOf(pick));
        t.setAttribute("x", pick[0]); t.setAttribute("y", pick[1]); t.setAttribute("text-anchor", pick[2]);
      } else t.remove();  // too crowded at this zoom; the square marker stays
    }
    // routes
    routes.forEach((r, i) => {
      const [ax, ay] = px(f, r.olon, r.olat), [bx, by] = spot[r.recycler] ? [spot[r.recycler].x, spot[r.recycler].y] : px(f, r.lon, r.lat);
      const mx = (ax + bx) / 2, my = (ay + by) / 2, dx = bx - ax, dy = by - ay;
      const cx = mx - dy * 0.14, cy = my + dx * 0.14;
      const d = `M${ax},${ay} Q${cx},${cy} ${bx},${by}`;
      const len = Math.hypot(dx, dy) * 1.05;
      const on = state.hoverRoute === i;
      const path = s("path", { d, fill: "none", stroke: "var(--c-crit)", "stroke-width": (on ? 2.5 : 1.25) + r.n / 7, opacity: on ? 1 : state.hoverRoute == null ? 0.72 : 0.2,
        "stroke-linecap": "round", class: animate ? "draw" : "", style: `--len:${Math.ceil(len)};animation-delay:${250 + i * 70}ms` });
      const hit = s("path", { d, fill: "none", stroke: "transparent", "stroke-width": 14, style: "cursor:pointer" });
      hit.addEventListener("pointermove", (e) => { tip(e, routeTip(r)); setHoverRoute(i); });
      hit.addEventListener("pointerleave", () => { hideTip(); setHoverRoute(null); });
      hit.addEventListener("click", () => select(r.recycler));
      g.append(path, hit);
    });
    // recyclers
    const sorted = [...recyclers].sort((a, b) => a.score - b.score);
    sorted.forEach((r, i) => {
      const { x, y, tx, ty, rad } = spot[r.id];
      if (Math.hypot(x - tx, y - ty) > 1.5) {
        g.append(s("line", { x1: tx, y1: ty, x2: x, y2: y, stroke: "var(--c-ink2)", "stroke-width": 1, opacity: 0.55 }),
          s("circle", { cx: tx, cy: ty, r: 2, fill: "var(--c-ink2)" }));
      }
      const sel = state.sel === r.id;
      const node = s("g", { class: "mp-dot", tabindex: 0, role: "button", "aria-label": `${r.name}, ${BAND_WORD[r.band]} risk` });
      if (sel) node.append(s("circle", { cx: x, cy: y, r: rad + 6, fill: "none", stroke: "var(--c-ink)", "stroke-width": 1.5 }));
      node.append(s("circle", { cx: x, cy: y, r: rad, fill: BAND_HEX[r.band], stroke: "var(--c-paper)", "stroke-width": 1.75,
        class: animate ? "pop" : "", style: `animation-delay:${150 + i * 25}ms;transform-origin:${x}px ${y}px` }));
      const [lx, ly, la] = recLabels[r.id] || [];
      if (recLabels[r.id]) node.append(s("text", { x: lx, y: ly, "text-anchor": la, "font-size": 11.5, "font-weight": 500, "font-family": "Source Code Pro",
        fill: "var(--c-ink)", "paint-order": "stroke", stroke: "var(--c-paper)", "stroke-width": 3 }, r.id));
      node.addEventListener("pointermove", (e) => tip(e, `<b>${esc(r.name)}</b> <span class="mono">${r.id}</span><br>${BAND_WORD[r.band]} · score ${fmt(r.score)}<br>${fmt(r.t_out)} t certified`));
      node.addEventListener("pointerleave", hideTip);
      node.addEventListener("click", () => select(r.id));
      node.addEventListener("keydown", (e) => { if (e.key === "Enter") select(r.id); });
      g.append(node);
    });
  }

  /** Screen positions for every recycler, pushed apart where markers would overlap. */
  function spread(f) {
    const pts = recyclers.map((r) => {
      const [x, y] = px(f, r.lon, r.lat);
      return { id: r.id, x, y, tx: x, ty: y, rad: 5 + Math.sqrt(r.t_out) / 16 };
    });
    const GAP = 3;
    for (let it = 0; it < 60; it++) {
      let moved = false;
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i], b = pts[j];
        let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        const need = a.rad + b.rad + GAP;
        if (d >= need) continue;
        if (d < 0.01) { dx = 1; dy = 0; d = 1; }
        const push = (need - d) / 2, ux = dx / d, uy = dy / d;
        a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push;
        moved = true;
      }
      if (!moved) break;
    }
    return Object.fromEntries(pts.map((p) => [p.id, p]));
  }

  // graticule, edge degree labels, scale bar and extent readout: the instrument frame
  function graticule(f, g) {
    const lonAt = (x) => (x - f.tx) / f.k / 10;
    const latAt = (y) => (Math.atan(Math.exp((-(y - f.ty) / f.k / 10) * Math.PI / 180)) * 360) / Math.PI - 90;
    const L = lonAt(0), R = lonAt(W), T = latAt(0), B = latAt(H);
    const step = R - L > 22 ? 5 : 2;
    const grat = s("g", { class: "mp-grat" });
    const txt = (x, y, t, a) => s("text", { x, y, "text-anchor": a, "font-size": 9.5, "font-family": "Source Code Pro", fill: "var(--c-axis)", "letter-spacing": "0.04em" }, t);
    for (let lon = Math.ceil(L / step) * step; lon <= R; lon += step) {
      const [x] = px(f, lon, 0);
      grat.append(s("line", { x1: x, x2: x, y1: 0, y2: H, stroke: "var(--c-grid)" }), s("line", { x1: x, x2: x, y1: 0, y2: 6, stroke: "var(--c-axis)" }));
      if (x > 40 && x < W - 40) grat.append(txt(x, 18, `${lon}°E`, "middle"));
    }
    for (let lat = Math.ceil(B / step) * step; lat <= T; lat += step) {
      const [, y] = px(f, 0, lat);
      grat.append(s("line", { x1: 0, x2: W, y1: y, y2: y, stroke: "var(--c-grid)" }), s("line", { x1: 0, x2: 6, y1: y, y2: y, stroke: "var(--c-axis)" }));
      if (y > 30 && y < H - 40) grat.append(txt(10, y - 4, `${lat}°N`, "start"));
    }
    // scale bar at the map's centre latitude
    const midLat = (T + B) / 2, pxPerKm = (10 * f.k) / (111.32 * Math.cos((midLat * Math.PI) / 180));
    const km = [100, 200, 250, 500, 1000].find((v) => v * pxPerKm > 90) || 1000, len = km * pxPerKm;
    const sx = W - len - 18, sy = H - 18;
    grat.append(s("rect", { x: sx, y: sy - 4, width: len / 2, height: 4, fill: "var(--c-ink)" }),
      s("rect", { x: sx + len / 2, y: sy - 4, width: len / 2, height: 4, fill: "none", stroke: "var(--c-ink)", "stroke-width": 1 }),
      txt(sx, sy - 10, "0", "start"), txt(sx + len, sy - 10, `${km} km`, "end"));
    g.append(grat);
    readout.textContent = `${T.toFixed(1)}°N ${L.toFixed(1)}°E  ·  ${B.toFixed(1)}°N ${R.toFixed(1)}°E  ·  MERCATOR`;
  }

  function zoomTo(key) {
    const from = [...cur], to = EXTENTS[key];
    state.extent = key;
    if (reducedMotion()) { cur = [...to]; place(frame(cur)); return; }
    const t0 = performance.now(), dur = 520;
    const ease = (t) => 1 - Math.pow(1 - t, 4);
    const step = (now) => {
      const t = Math.min(1, (now - t0) / dur), e = ease(t);
      cur = from.map((v, i) => v + (to[i] - v) * e);
      place(frame(cur));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function setHoverRoute(i) {
    if (state.hoverRoute === i) return;
    state.hoverRoute = i;
    place(frame(cur));
    for (const tr of tbody.children) tr.classList.toggle("hl", +tr.dataset.i === i);
  }

  function select(id) {
    state.sel = id;
    place(frame(cur));
    drawSide();
  }

  function drawSide() {
    const r = store.byId[state.sel];
    const own = routes.filter((x) => x.recycler === r.id);
    side.replaceChildren(
      h("div.mp-side-head", h("div.sub2", "Selected site"), h("h2.mp-name", r.name),
        h("div.sub2", h("span.mono", r.id), ` · ${r.state} · `, h("span.mono", `${r.lat.toFixed(2)}°N ${r.lon.toFixed(2)}°E`))),
      h("div.mp-side-score", h("span.n", { style: { color: BAND_HEX[r.band] } }, fmt(r.score)), h("span.muted", "/100"), bandTag(r.band)),
      h("dl.mp-facts",
        h("div", h("dt", "E-way bills"), h("dd.num", fmt(r.n_bills))),
        h("div", h("dt", "Impossibly fast"), h("dd.num" + (r.n_impossible ? ".neg" : ""), fmt(r.n_impossible))),
        h("div", h("dt", "Waste received"), h("dd.num", `${fmt(r.t_in)} t`)),
        h("div", h("dt", "Certified"), h("dd.num", `${fmt(r.t_out)} t`))),
      own.length ? h("div.mp-own", h("div.lbl", "Flagged routes into this site"),
        own.map((x) => h("div.mp-own-row", h("span", x.city), h("span.mono.neg", `${fmt(x.kmh)} km/h`), h("span.muted", `${x.n} trucks`))))
        : h("p.mp-none", r.reasons.length ? "No impossible truck journeys. This site is flagged by other checks." : "No red flags at this site."),
      h("a.btn.mp-open", { href: `#/report/${r.id}` }, "Open dossier", icon("arrowR", 14)));
    side.classList.remove("pop"); void side.offsetWidth; side.classList.add("pop");
  }

  routes.forEach((r, i) => {
    const dest = store.byId[r.recycler];
    tbody.append(h("tr", { "data-i": i, onpointerenter: () => setHoverRoute(i), onpointerleave: () => setHoverRoute(null), onclick: () => select(r.recycler) },
      h("td", h("div.name", `${r.city} → ${dest.name}`), h("div.sub2", h("span.mono", r.bill), ` · into ${dest.id}`)),
      h("td.r.num", `${fmt(r.km)} km`),
      h("td", h("div.mono.mp-time", `${r.dispatch.replace("T", " ")} → ${r.arrival.slice(11)}`), h("div.sub2", `${hours(r.hours)} on the road`)),
      h("td.r", h("div.mp-speed", h("span.mono.neg", `${fmt(r.kmh)} km/h`),
        h("span.mp-sbar", h("i.grow-x", { style: { width: `${(r.kmh / maxKmh) * 100}%`, "--i": i } }), h("b", { style: { left: `${(80 / maxKmh) * 100}%` } })))),
      h("td.r.num", fmt(r.n)),
      h("td.mp-why", `${fmt(r.kmh / 80, 0)}× the ${meta.speed_limit_kmh} km/h ceiling. No goods truck covers ${fmt(r.km)} km in ${hours(r.hours)}.`)));
  });

  (async () => {
    try {
      geoCache ||= await (await fetch("/assets/geo.json")).json();
    } catch {
      stage.replaceChildren(h("p.muted", { style: { padding: "24px" } }, "The map outline could not be loaded."));
      return;
    }
    build(true);
    drawSide();
    let lastW = stage.clientWidth;
    // leaving the page detaches the stage (width 0): skip that redraw, it would divide by zero
    new ResizeObserver(() => { if (stage.isConnected && stage.clientWidth > 0 && Math.abs(stage.clientWidth - lastW) > 2) { lastW = stage.clientWidth; build(false); } }).observe(stage);
  })();

  function routeTip(r) {
    return `<b>${esc(r.city)} → ${esc(store.byId[r.recycler].name)}</b><br>${fmt(r.km)} km in ${hours(r.hours)}<br><span style="color:#ffb4ac">${fmt(r.kmh)} km/h implied</span> · ${r.n} trucks`;
  }
}
