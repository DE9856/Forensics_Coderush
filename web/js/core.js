// Core helpers: DOM, formatting, icons, tooltip, drawer, data access.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** h('div.cls#id', {attrs}, ...children) — tiny element builder. */
export function h(tag, attrs, ...kids) {
  const [, name, rest = ""] = tag.match(/^([a-z0-9-]+)(.*)$/i);
  const el = document.createElement(name);
  rest.replace(/([.#])([\w-]+)/g, (_, t, v) => (t === "." ? el.classList.add(v) : (el.id = v)));
  if (attrs && (typeof attrs !== "object" || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "style" && typeof v === "object") {
      for (const [sk, sv] of Object.entries(v)) sk.startsWith("--") ? el.style.setProperty(sk, sv) : (el.style[sk] = sv);
    }
    else if (k === "html") el.innerHTML = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  append(el, kids);
  return el;
}
function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
/** Parse an SVG/HTML string into a node. */
export function frag(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ------------------------------------------------------------- formatting
const nf = (d) => new Intl.NumberFormat("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmt = (v, d = 0) => nf(d).format(v);
export const pct = (v, d = 0) => `${fmt(v * 100, d)}%`;
export const ratio = (v) => `${fmt(v, 1)}×`;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthShort = (m) => `${MON[+m.slice(5, 7) - 1]} ${m.slice(2, 4)}`;
export const monthLong = (m) => `${MON[+m.slice(5, 7) - 1]} 20${m.slice(2, 4)}`;
export const dateShort = (iso) => `${+iso.slice(8, 10)} ${MON[+iso.slice(5, 7) - 1]}`;
export const hours = (h) => (h < 1 ? `${Math.round(h * 60)} min` : `${fmt(h, 1)} h`);
export const BAND_WORD = { CRITICAL: "Critical", HIGH: "High", WATCH: "Watch", LOW: "Low" };
export const BAND_COLOR = { CRITICAL: "var(--critical)", HIGH: "var(--high)", WATCH: "var(--watch)", LOW: "var(--low)" };
export const BAND_HEX = { CRITICAL: "var(--c-crit)", HIGH: "var(--c-high)", WATCH: "var(--c-watch)", LOW: "var(--c-low)" };
/** One-letter codes for the six checks, used everywhere a check is shown in compact form. */
export const CHECK_CODE = { physics: "E", mass_balance: "M", logistics: "T", circular: "C", benford: "B", deadline: "D" };
export const CHECK_NOUN = { physics: "Electricity", mass_balance: "Mass balance", logistics: "Truck logistics",
  circular: "Circular trading", benford: "Benford digits", deadline: "Deadline rush" };
export const STATUS = {
  CRITICAL: "Audit immediately", HIGH: "Audit recommended", WATCH: "Monitor", LOW: "No action",
};

export const bandTag = (b) => h("span.band." + b, BAND_WORD[b]);

// ------------------------------------------------------------------ icons
const P = {
  ranking: '<path d="M10 6h11M10 12h11M10 18h11"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
  report: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  network: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  store: '<path d="M3 9 4.5 4h15L21 9M3 9h18v11H3zM9 20v-6h6v6"/>',
  qr: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2"/>',
  satellite: '<path d="m13 7-4-4-4 4 4 4M11 13l4 4 4-4-4-4M8 16l-5 5M10 14l4-4"/><path d="M16.5 2.5a5 5 0 0 1 5 5"/>',
  chevL: '<path d="m15 18-6-6 6-6"/>', chevR: '<path d="m9 18 6-6-6-6"/>', chevD: '<path d="m6 9 6 6 6-6"/>',
  arrowR: '<path d="M5 12h14M13 6l6 6-6 6"/>', arrowUp: '<path d="M12 19V5M6 11l6-6 6 6"/>', arrowDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  alert: '<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/>', check: '<path d="m5 12 5 5 9-10"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
  scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>', lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>', target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
};
export function icon(name, size = 16) {
  return frag(`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ""}</svg>`);
}
export const MARK = `<svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><rect x="1" y="1" width="28" height="28" fill="none" stroke="#eeeadf" stroke-width="1.5"/><circle cx="13.5" cy="13.5" r="6" fill="none" stroke="#8fb8ea" stroke-width="2"/><path d="m18 18 5.5 5.5" stroke="#8fb8ea" stroke-width="2.2" stroke-linecap="square"/><path d="M10.5 13.5h6M13.5 10.5v6" stroke="#eeeadf" stroke-width="1.2"/></svg>`;

// ---------------------------------------------------------------- tooltip
let tipEl;
export function tip(evt, html) {
  tipEl ||= document.body.appendChild(h("div.tip", { role: "tooltip" }));
  if (!html) { tipEl.classList.remove("on"); return; }
  tipEl.innerHTML = html;
  const pad = 14, r = tipEl.getBoundingClientRect();
  let x = evt.clientX + pad, y = evt.clientY + pad;
  if (x + r.width > innerWidth - 8) x = evt.clientX - r.width - pad;
  if (y + r.height > innerHeight - 8) y = evt.clientY - r.height - pad;
  tipEl.style.left = `${x}px`; tipEl.style.top = `${y}px`;
  tipEl.classList.add("on");
}
export const hideTip = () => tip(null, null);
/** Attach a tooltip to an element. html may be a function. */
export function withTip(el, html) {
  el.addEventListener("pointermove", (e) => tip(e, typeof html === "function" ? html() : html));
  el.addEventListener("pointerleave", hideTip);
  return el;
}

// ----------------------------------------------------------------- drawer
let lastFocus;
export function openDrawer(title, body, actions = []) {
  closeDrawer(true);
  lastFocus = document.activeElement;
  const scrim = h("div.scrim", { onclick: () => closeDrawer() });
  const close = h("button.btn.ghost.icon-btn", { "aria-label": "Close", onclick: () => closeDrawer() }, icon("x"));
  const d = h("aside.drawer", { role: "dialog", "aria-modal": "true", "aria-label": title },
    h("div.drawer-head", h("div.h-sec", { style: { flex: 1 } }, title), ...actions, close),
    h("div.drawer-body", body));
  document.body.append(scrim, d);
  requestAnimationFrame(() => { scrim.classList.add("on"); d.classList.add("on"); close.focus(); });
  document.addEventListener("keydown", escClose);
}
function escClose(e) { if (e.key === "Escape") closeDrawer(); }
export function closeDrawer(instant) {
  document.removeEventListener("keydown", escClose);
  for (const el of $$(".drawer, .scrim")) {
    if (instant) { el.remove(); continue; }
    el.classList.remove("on");
    setTimeout(() => el.remove(), 330);
  }
  if (!instant && lastFocus) lastFocus.focus?.();
}

// --------------------------------------------------------------- markdown
/** Minimal renderer for the audit notice (headings, bold, italics, lists, rules). */
export function markdown(md) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/_(.+?)_/g, "<i>$1</i>");
  let out = "", list = false;
  for (const raw of md.split("\n")) {
    const line = raw.replace(/\s+$/, "");
    const li = line.match(/^\d+\.\s+(.*)/);
    if (!li && list) { out += "</ol>"; list = false; }
    if (li) { if (!list) { out += "<ol>"; list = true; } out += `<li>${inline(li[1])}</li>`; }
    else if (line.startsWith("## ")) out += `<h3>${inline(line.slice(3))}</h3>`;
    else if (line.startsWith("# ")) out += `<h2>${inline(line.slice(2))}</h2>`;
    else if (line === "---") out += "<hr>";
    else if (line) out += `<p>${inline(line)}</p>`;
  }
  return out + (list ? "</ol>" : "");
}

export function download(name, text, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Stagger reveal: give each element an index for the CSS animation delay. */
export function reveal(els) { els.forEach((el, i) => { el.classList.add("rv"); el.style.setProperty("--i", i); }); }

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// ------------------------------------------------------------------- data
export const store = { data: null, byId: {}, brandById: {} };
export async function loadData() {
  const res = await fetch("/api/data");
  if (!res.ok) throw new Error(`The data service answered ${res.status}`);
  const d = await res.json();
  store.data = d;
  store.byId = Object.fromEntries(d.recyclers.map((r) => [r.id, r]));
  store.brandById = Object.fromEntries(d.brands.map((b) => [b.id, b]));
  return d;
}
export const rec = (id) => store.byId[id];
