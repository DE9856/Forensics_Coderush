// SVG chart helpers drawn to the design system: few gridlines, no axis lines but the
// baseline, one hue on the main data, annotations on the event that matters.
import { esc, fmt, hideTip, monthShort, monthLong, ratio, tip } from "./core.js";

const NS = "http://www.w3.org/2000/svg";
export function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  const vars = [];
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (typeof v === "string" && v.startsWith("var(") && k !== "style") vars.push([k, v]);
    else el.setAttribute(k, v);
  }
  // after any style attribute, so a `style` string never wipes a themed colour
  for (const [k, v] of vars) el.style.setProperty(k, v);
  for (const k of kids.flat()) if (k != null) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}

export function niceTicks(max, count = 4) {
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw);
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(+v.toFixed(6));
  return { ticks, top };
}

/** Render fn(width) into el now and whenever el's width changes (without replaying entry motion). */
export function responsive(el, fn) {
  let w = 0, first = true;
  const draw = () => {
    const nw = Math.round(el.clientWidth);
    if (!nw || nw === w) return;
    w = nw;
    el.replaceChildren(fn(w, first));
    el.classList.toggle("no-motion", !first);
    first = false;
  };
  const ro = new ResizeObserver(() => requestAnimationFrame(draw));
  ro.observe(el);
  draw();
  return el;
}

const AX = { fill: "var(--c-axis)", "font-size": 11.5, "font-family": "Red Hat Text" };

// --------------------------------------------------- claims vs capacity
export function claimsChart(r, { height = 340 } = {}) {
  const box = document.createElement("div");
  box.className = "chart";
  return responsive(box, (W, animate) => {
    const m = { l: 52, r: 16, t: 40, b: 30 };
    const w = W - m.l - m.r, hgt = height - m.t - m.b;
    const months = r.months, lim = r.limit_month;
    const maxV = Math.max(lim, ...months.map((x) => x.t));
    const { ticks, top } = niceTicks(maxV * 1.08, 4);
    const x = (i) => m.l + (i + 0.5) * (w / months.length);
    const y = (v) => m.t + hgt - (v / top) * hgt;
    const svg = s("svg", { width: W, height, viewBox: `0 0 ${W} ${height}`, role: "img",
      "aria-label": `Monthly claims for ${r.name} against a physical capacity of ${fmt(lim)} tonnes a month` });

    for (const t of ticks) {
      svg.append(s("line", { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), stroke: t === 0 ? "var(--c-base)" : "var(--c-grid)" }));
      svg.append(s("text", { ...AX, x: m.l - 10, y: y(t) + 4, "text-anchor": "end" }, `${fmt(t)} t`));
    }
    months.forEach((mo, i) => {
      if (i % (W < 560 ? 2 : 1) === 0) svg.append(s("text", { ...AX, x: x(i), y: height - 8, "text-anchor": "middle" }, monthShort(mo.m)));
    });

    // exceedance: area between the claims line and the limit, where claims are above it
    const over = months.some((mo) => mo.t > lim);
    const pts = months.map((mo, i) => [x(i), y(mo.t)]);
    if (over) {
      const clipId = `clip-${r.id}-${W}`;
      svg.append(s("defs", {}, s("clipPath", { id: clipId }, s("rect", { x: 0, y: 0, width: W, height: y(lim) }))));
      const area = `M${pts[0][0]},${y(lim)} ` + pts.map((p) => `L${p[0]},${p[1]}`).join(" ") + ` L${pts.at(-1)[0]},${y(lim)} Z`;
      svg.append(s("path", { d: area, fill: "var(--c-crit)", opacity: 0.12, "clip-path": `url(#${clipId})`, class: animate ? "fade-in" : "" }));
    } else {
      const area = `M${pts[0][0]},${y(0)} ` + pts.map((p) => `L${p[0]},${p[1]}`).join(" ") + ` L${pts.at(-1)[0]},${y(0)} Z`;
      svg.append(s("path", { d: area, fill: "var(--c-accent)", opacity: 0.07, class: animate ? "fade-in" : "" }));
    }

    // physical limit
    svg.append(s("line", { x1: m.l, x2: W - m.r, y1: y(lim), y2: y(lim), stroke: "var(--c-ink)", "stroke-width": 1.5, "stroke-dasharray": "5 4" }));
    const limLbl = s("text", { x: W - m.r, y: y(lim) + (over ? 16 : -8), "text-anchor": "end", "font-size": 12, "font-weight": 600,
      fill: "var(--c-ink)", "font-family": "Red Hat Text" }, `Physical capacity ${fmt(lim)} t/month`);
    svg.append(s("rect", { x: W - m.r - 196, y: y(lim) + (over ? 4 : -21), width: 196, height: 17, fill: "var(--c-paper)", opacity: 0.9 }), limLbl);

    // claims line
    const lineD = "M" + pts.map((p) => p.join(",")).join(" L");
    const len = pts.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
    svg.append(s("path", { d: lineD, fill: "none", stroke: over ? "var(--c-crit)" : "var(--c-accent)", "stroke-width": 2.25,
      "stroke-linejoin": "round", class: animate ? "draw" : "", style: `--len:${Math.ceil(len)}` }));
    months.forEach((mo, i) => svg.append(s("circle", { cx: x(i), cy: y(mo.t), r: 3.5, fill: "var(--c-paper)",
      stroke: mo.t > lim ? "var(--c-crit)" : "var(--c-accent)", "stroke-width": 2, class: animate ? "fade-in" : "", style: `--i:${i}` })));

    // annotation on the peak month
    const pk = months.reduce((a, b, i) => (b.t > months[a].t ? i : a), 0);
    const pr = months[pk].t / lim;
    const ax = Math.min(Math.max(x(pk), m.l + 120), W - m.r - 120);
    svg.append(s("line", { x1: x(pk), x2: x(pk), y1: y(months[pk].t) - 6, y2: 22, stroke: "var(--c-ink)", "stroke-width": 1 }));
    svg.append(s("text", { x: ax, y: 16, "text-anchor": "middle", "font-size": 12.5, "font-family": "Red Hat Text", fill: "var(--c-ink)" },
      s("tspan", { "font-weight": 600 }, `Peak ${monthShort(months[pk].m)}: ${fmt(months[pk].t)} t`),
      s("tspan", { fill: pr > 1 ? "var(--c-crit)" : "var(--c-axis)" }, `  ·  ${pr > 1 ? ratio(pr) + " capacity" : fmt(pr * 100) + "% of capacity"}`)));

    // hover crosshair
    const guide = s("line", { y1: m.t - 8, y2: m.t + hgt, stroke: "var(--c-ink)", "stroke-width": 1, opacity: 0 });
    svg.append(guide);
    const hit = s("rect", { x: m.l, y: m.t, width: w, height: hgt, fill: "transparent" });
    hit.addEventListener("pointermove", (e) => {
      const bx = svg.getBoundingClientRect();
      const i = Math.max(0, Math.min(months.length - 1, Math.floor(((e.clientX - bx.left) - m.l) / (w / months.length))));
      const mo = months[i], rr = mo.t / lim;
      guide.setAttribute("x1", x(i)); guide.setAttribute("x2", x(i)); guide.setAttribute("opacity", 0.25);
      tip(e, `<b>${monthLong(mo.m)}</b><br>Claimed ${fmt(mo.t)} t<br>Capacity ${fmt(lim)} t<br>` +
        (rr > 1 ? `<span style="color:#ffb4ac">${ratio(rr)} — physically impossible</span>` : `${fmt(rr * 100)}% of capacity`));
    });
    hit.addEventListener("pointerleave", () => { guide.setAttribute("opacity", 0); hideTip(); });
    svg.append(hit);
    return svg;
  });
}

// ------------------------------------------------------- simple line chart
export function lineChart(series, { height = 220, max, ref, refLabel, color = "var(--c-accent)", unit = "", label = "" } = {}) {
  const box = document.createElement("div");
  box.className = "chart";
  return responsive(box, (W, animate) => {
    const m = { l: 40, r: 16, t: 16, b: 28 };
    const w = W - m.l - m.r, hg = height - m.t - m.b;
    const { ticks, top } = niceTicks(max ?? Math.max(...series.map((d) => d.v)) * 1.1, 3);
    const x = (i) => m.l + (i / (series.length - 1)) * w;
    const y = (v) => m.t + hg - (v / top) * hg;
    const svg = s("svg", { width: W, height, viewBox: `0 0 ${W} ${height}`, role: "img", "aria-label": label });
    for (const t of ticks) {
      svg.append(s("line", { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), stroke: t === 0 ? "var(--c-base)" : "var(--c-grid)" }));
      svg.append(s("text", { ...AX, x: m.l - 8, y: y(t) + 4, "text-anchor": "end" }, fmt(t)));
    }
    if (ref) {
      svg.append(s("rect", { x: m.l, width: w, y: y(ref[1]), height: y(ref[0]) - y(ref[1]), fill: "var(--c-accent)", opacity: 0.07 }));
      svg.append(s("text", { ...AX, x: W - m.r - 4, y: y(ref[1]) + 14, "text-anchor": "end", fill: "var(--c-accent)" }, refLabel));
    }
    const last = series.length - 1;
    series.forEach((d, i) => { if ((i % 2 === 0 && i < last - 1) || i === last) svg.append(s("text", { ...AX, x: x(i), y: height - 6, "text-anchor": i === 0 ? "start" : i === series.length - 1 ? "end" : "middle" }, d.label)); });
    const pts = series.map((d, i) => [x(i), y(d.v)]);
    const len = pts.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
    svg.append(s("path", { d: "M" + pts.map((p) => p.join(",")).join(" L"), fill: "none", stroke: color, "stroke-width": 2.25,
      class: animate ? "draw" : "", style: `--len:${Math.ceil(len)}` }));
    series.forEach((d, i) => {
      const c = s("circle", { cx: x(i), cy: y(d.v), r: 9, fill: "transparent" });
      c.addEventListener("pointermove", (e) => tip(e, `<b>${esc(d.label)}</b><br>${fmt(d.v)}${unit}`));
      c.addEventListener("pointerleave", hideTip);
      svg.append(s("circle", { cx: x(i), cy: y(d.v), r: 2.5, fill: color }), c);
    });
    return svg;
  });
}
