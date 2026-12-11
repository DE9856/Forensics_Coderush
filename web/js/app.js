// App shell: sidebar, top bar, hash router, page transitions.
import { $, MARK, closeDrawer, frag, h, hideTip, icon, loadData, reducedMotion, store } from "./core.js";
import { accountChip, refreshUser } from "./auth.js";

const NAV = [
  { group: "Investigate", items: [
    { id: "ranking", label: "Risk ranking", icon: "ranking" },
    { id: "report", label: "Recycler reports", icon: "report" },
    { id: "map", label: "Risk map", icon: "map" },
    { id: "network", label: "Certificate network", icon: "network" },
  ] },
  { group: "Live verification", items: [
    { id: "physics", label: "Physics check", icon: "zap" },
    { id: "meter", label: "Tamper-proof meter", icon: "shield" },
    { id: "judge", label: "Judge mode", icon: "file" },
    { id: "alerts", label: "Alerts", icon: "alert" },
    { id: "ledger", label: "Evidence ledger", icon: "lock" },
  ] },
  { group: "Brand intelligence", items: [
    { id: "brand", label: "Brand due diligence", icon: "store" },
  ] },
  { group: "Roadmap", mock: true, items: [
    { id: "qr", label: "QR ground truth", icon: "qr" },
    { id: "satellite", label: "Satellite verification", icon: "satellite", mock: true },
  ] },
];
// what each page is, as a working instrument: printed above its title
const KIND = { map: "Geospatial intelligence", network: "Relationship analysis", physics: "Scientific instrument",
  meter: "Secure evidence console", brand: "Procurement intelligence", qr: "Field collection", satellite: "Remote sensing",
  judge: "Live scoring", alerts: "Notification log", ledger: "Tamper-evident record" };
const PAGES = Object.fromEntries(NAV.flatMap((g) => g.items.map((it) => [it.id, { ...it, group: g.group }])));
// pages reached from the top bar, not the sidebar
PAGES.signin = { id: "signin", label: "Sign in", group: "Account" };
PAGES.signup = { id: "signup", label: "Create account", group: "Account" };
PAGES.inbox = { id: "inbox", label: "Your alerts", group: "Account" };
PAGES.preflight = { id: "preflight", label: "Pre-flight check", group: "Live verification" };
const loaders = {
  ranking: () => import("./pages/ranking.js"), report: () => import("./pages/report.js"),
  map: () => import("./pages/map.js"), network: () => import("./pages/network.js"),
  physics: () => import("./pages/physics.js"), meter: () => import("./pages/meter.js"),
  brand: () => import("./pages/brand.js"), judge: () => import("./pages/judge.js"),
  signin: () => import("./pages/signin.js"), signup: () => import("./pages/signup.js"),
  inbox: () => import("./pages/inbox.js"), preflight: () => import("./pages/preflight.js"),
  alerts: () => import("./pages/alerts.js"), ledger: () => import("./pages/ledger.js"), qr: () => import("./pages/qr.js"), satellite: () => import("./pages/satellite.js"),
};

let shell, view, crumbs, actions;

function buildShell() {
  let n = 0;
  const nav = h("nav", { "aria-label": "Main" }, NAV.map((g) => h("div.nav-group",
    h("div.nav-label", g.group),
    g.items.map((it) => h("a.nav-item", { href: `#/${it.id}`, "data-page": it.id, title: it.label },
      h("span.nx", String(++n).padStart(2, "0")), h("span.nav-text", it.label), it.mock ? h("span.tag-mock", "MOCKUP") : null)))));
  const collapse = h("button.collapse-btn", { "aria-label": "Collapse sidebar", onclick: () => {
    shell.classList.toggle("collapsed");
    localStorage.setItem("epr-collapsed", shell.classList.contains("collapsed") ? "1" : "");
  } }, icon("chevL", 16), h("span", "Collapse"));
  const side = h("aside.side", { "aria-label": "Sidebar" },
    h("a.brand", { href: "#/ranking", "aria-label": "EPR-Forensics home" }, frag(MARK),
      h("span.brand-name", "EPR", h("span", "/"), "Forensics", h("span.brand-sub", "FORENSIC INTELLIGENCE"))),
    nav,
    h("div.side-foot", h("b", "SIMULATED DATASET"),
      "Recycler and brand names are fictional. Fraud patterns are modelled on documented real cases."),
    collapse);
  crumbs = h("div.crumbs");
  actions = h("div.page-actions");
  const menu = h("button.btn.ghost.icon-btn.menu-btn", { "aria-label": "Open navigation",
    onclick: () => shell.classList.toggle("nav-open") }, icon("menu", 18));
  const topbar = h("header.topbar", menu, crumbs, h("div.top-right",
    h("span.period", "CASE ", h("span.mono", "EPR-FY26"), " · APR 2025 – MAR 2026"),
    h("span.sim-tag", { title: "All figures come from a simulated dataset" }, "SIMULATED DEMO DATA"), actions, accountChip()));
  view = h("main.view", { id: "view", tabindex: "-1" });
  shell = h("div.shell", side, h("div.main", h("div.sheet", topbar, view)));
  if (localStorage.getItem("epr-collapsed")) shell.classList.add("collapsed");
  side.addEventListener("click", (e) => { if (e.target.closest("a")) shell.classList.remove("nav-open"); });
  document.body.replaceChildren(shell);
}

function parse() {
  const [, page = "ranking", arg] = location.hash.match(/^#\/([\w-]+)?\/?([\w-]+)?/) || [];
  return { page: PAGES[page] ? page : "ranking", arg };
}

let token = 0;
async function route() {
  const { page, arg } = parse();
  const my = ++token;
  hideTip();
  closeDrawer(true);
  for (const a of document.querySelectorAll(".nav-item")) {
    if (a.dataset.page === page) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  const meta = PAGES[page];
  crumbs.replaceChildren(h("span.grp", meta.group), h("span.sep", "/"), h("b", meta.label));
  actions.replaceChildren();
  const mod = await loaders[page]();
  if (my !== token) return;
  const swap = () => {
    view.replaceChildren();
    view.classList.remove("leaving");
    try {
      mod.render(view, { arg, setActions: (...nodes) => actions.replaceChildren(...nodes), setCrumb: (t) => crumbs.lastChild.replaceWith(h("b", t)) });
      const ph = view.querySelector(".page-head > div:first-child");
      if (ph && KIND[page] && !ph.querySelector(".kicker")) {
        const no = String(NAV.flatMap((g) => g.items).findIndex((it) => it.id === page) + 1).padStart(2, "0");
        ph.prepend(h("div.tl.kicker", h("span.ref", no), `  ${meta.group} · ${KIND[page]}`));
      }
    } catch (err) {
      console.error(err);
      view.replaceChildren(h("div.panel.panel-pad", h("div.h-sec", "This page could not be drawn"), h("p.muted", String(err))));
    }
    document.title = `${meta.label} · EPR-Forensics`;
  };
  if (view.childElementCount && !reducedMotion()) {
    view.classList.add("leaving");
    setTimeout(() => { if (my === token) { swap(); window.scrollTo({ top: 0 }); } }, 120);
  } else { swap(); window.scrollTo({ top: 0 }); }
}

async function boot() {
  buildShell();
  view.append(h("div.muted", "Loading the dataset…"));
  try {
    await Promise.all([loadData(), refreshUser()]);
  } catch (err) {
    view.replaceChildren(h("div.panel.panel-pad", { style: { maxWidth: "560px" } },
      h("div.h-sec", "The data service is not answering"),
      h("p.muted", "Start the app with ", h("span.mono", "python server.py"), " and reload this page. ", String(err.message))));
    return;
  }
  view.replaceChildren();
  window.addEventListener("hashchange", route);
  route();
}

boot();
export { store };
