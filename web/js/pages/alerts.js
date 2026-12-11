// Alerts (owner: Deepesh): log of email and Telegram alerts sent through n8n. See handoff/alerts-n8n.md.
import { bandTag, fmt, h, icon, reveal, store } from "../core.js";
import { ROLE_SHORT, session } from "../auth.js";

const STATUS_WORD = { sending: "Sending…", sent: "Delivered to n8n", error: "Failed", "not sent": "Not sent" };

export function render(view, ctx) {
  const flagged = store.data.recyclers.filter((r) => r.score >= 30);
  const pick = h("select.al-select", { "aria-label": "Recycler to alert on" },
    flagged.map((r) => h("option", { value: r.id }, `${r.id} · ${r.name} (${fmt(r.score)})`)));
  const sendBtn = h("button.btn.primary", { onclick: sendTest }, icon("alert"), h("span", "Send test alert"));
  ctx.setActions(h("a.btn.ghost", { href: "#/preflight" }, icon("check"), h("span", "Pre-flight check")), pick, sendBtn);

  const cfg = h("span.al-cfg");
  const tbody = h("tbody");
  const empty = h("div.al-empty.muted", "No alerts yet. An alert fires when a recycler's score crosses 30, for example a fraudster entered in Judge mode. Or press ", h("b", "Send test alert"), ".");

  const head = h("section.page-head", h("div", h("h1.h-page", "Alerts"),
    h("p.lede", "When a recycler crosses the audit threshold (score 30), everyone it concerns hears within seconds: ",
      h("b", "monitors"), " get the audit notice, the ", h("b", "plant"), " learns it was flagged, and the ",
      h("b", "companies"), " holding its certificates are warned, by email and on Telegram.")));
  const how = h("section.al-flow",
    ["Score crosses 30", "Server picks who it concerns: monitors, the plant, its buyers", "n8n emails each of them", "n8n posts on Telegram"]
      .map((t, i) => h("div.al-step", h("span.mono", `0${i + 1}`), h("span", t))));
  const log = h("section.panel",
    h("div.panel-head", h("h2.h-sec", "Alert log"), cfg),
    h("div.tbl-wrap", h("table.tbl.al-tbl", h("thead", h("tr",
      h("th", "Time"), h("th", "Recycler"), h("th", "Risk"), h("th", "Trigger"), h("th", "Email"), h("th", "Telegram"), h("th", "Status"))), tbody)),
    empty);

  const people = h("tbody");
  const peopleNote = h("div.al-empty.muted", "Nobody has signed up yet, so alerts reach nobody (apart from a regulator inbox, if one is set in .env). ",
    h("a", { href: "#/signup" }, "Create an account"), " as a monitor, a plant or a company.");
  const who = h("section.panel.al-who",
    h("div.panel-head", h("h2.h-sec", "Who gets alerts"), h("a.btn.ghost", { href: session.user ? "#/signin" : "#/signup" },
      session.user ? `Signed in as ${session.user.name}` : "Create an account")),
    h("div.tbl-wrap", h("table.tbl", h("thead", h("tr", h("th", "Name"), h("th", "Role"), h("th", "Plant or company"), h("th", "Gets"), h("th", "Telegram"))), people)),
    peopleNote);
  const GETS = { monitor: "Every flagged recycler", plant: "Its own plant flagged", company: "Recyclers it bought from flagged" };
  async function drawPeople() {
    try {
      const { accounts } = await (await fetch("/api/accounts")).json();
      peopleNote.hidden = accounts.length > 0;
      people.replaceChildren(...accounts.map((a) => h("tr" + (session.user && session.user.id === a.id ? ".al-me" : ""),
        h("td", h("b", a.name), h("div.sub2.mono", a.email)),
        h("td", ROLE_SHORT[a.role]),
        h("td", a.entity && a.entity !== "judge" ? [h("span.mono", a.entity), " ", a.entity_name || ""] : a.entity_name || "–"),
        h("td", GETS[a.role]),
        h("td", a.telegram ? h("span.al-ok", icon("check", 13), "linked") : h("span.muted", "email only")))));
    } catch (err) { console.error(err); }
  }

  view.append(head, how, log, who);
  reveal([head, how, log, who]);
  drawPeople();

  async function sendTest() {
    sendBtn.disabled = true;
    try {
      const res = await fetch("/api/alerts/test", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recycler_id: pick.value }) });
      if (!res.ok) throw new Error((await res.json()).error || res.statusText);
    } catch (err) { console.error(err); }
    sendBtn.disabled = false;
    poll();
  }

  const mark = (v) => (v == null ? h("span.muted", "–")
    : String(v).startsWith("failed") ? h("span.al-bad", { title: String(v) }, icon("x", 13), String(v).replace(/^failed:\s*/, ""))
    : h("span.al-ok", icon("check", 13), String(v)));
  function draw({ configured, items }) {
    cfg.replaceChildren(configured
      ? h("span.al-on", icon("check", 13), "n8n connected")
      : h("span.al-off", icon("alert", 13), "N8N_WEBHOOK_URL not set: alerts are logged, not sent"));
    empty.hidden = items.length > 0;
    tbody.replaceChildren(...items.map((e) => h("tr" + (e.status === "error" ? ".al-err" : ""),
      h("td.mono", e.at.slice(11, 19)),
      h("td", h("a", { href: `#/report/${e.recycler_id}` }, h("b", e.recycler_id), " ", e.name),
        e.brands.length ? h("div.sub2", `${e.brands.length} brand${e.brands.length > 1 ? "s" : ""}: ${e.brands.join(", ")}`) : null),
      h("td", bandTag(e.band), h("div.sub2.mono", e.previous == null ? `score ${fmt(e.score)}` : `${fmt(e.previous)} → ${fmt(e.score)}`)),
      h("td", e.source, (e.to || []).length
        ? h("div.sub2", `to ${e.to.map((p) => `${p.name} (${ROLE_SHORT[p.role].toLowerCase()})`).join(", ")}`)
        : e.notify_email ? h("div.sub2", "+ judge's email") : null),
      h("td", mark(e.email)),
      h("td", mark(e.telegram)),
      h("td", h("span.al-st." + e.status.replace(" ", "-"), STATUS_WORD[e.status] || e.status),
        e.error ? h("div.sub2", e.error) : null))));
  }

  let timer;
  async function poll() {
    clearTimeout(timer);
    if (!view.contains(log)) return;            // page was left
    try { draw(await (await fetch("/api/alerts")).json()); } catch (err) { console.error(err); }
    timer = setTimeout(poll, 3000);
  }
  poll();
}
