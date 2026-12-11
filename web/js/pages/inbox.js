// Inbox (owner: Deepesh): every alert sent to the signed-in person, exactly as sent, and whether it arrived.
// Works with no internet: the app writes each message itself (features/messages.py), so it lands here even
// when Gmail, Telegram or n8n can't be reached. See features/alerts.py (GET /api/inbox).
import { bandTag, fmt, h, icon, markdown, reveal } from "../core.js";
import { ROLE_SHORT, api, session, unread } from "../auth.js";

const WHY = { monitor: "You monitor every recycler", "own plant": "This is your plant",
  "bought its certificates": "You bought certificates from it", test: "Test alert" };
const CH = { sent: ["ok", "check", "Delivered"], failed: ["bad", "x", "Failed"], "not sent": ["off", "x", "Not sent"],
  "not linked": ["off", null, "Not linked"], sending: ["wait", null, "Sending…"] };

export function render(view) {
  const head = h("section.page-head", h("div", h("h1.h-page", "Your alerts"),
    h("p.lede", "Every alert sent to you, word for word, and whether email and Telegram got it to you. ",
      h("b", "If the internet is down, it still lands here."))));
  view.append(head);
  reveal([head]);

  if (!session.user) {
    view.append(h("section.panel.panel-pad.ib-empty", h("p", "Sign in to see the alerts sent to you."),
      h("a.btn.primary", { href: "#/signin" }, h("span", "Sign in"), icon("arrowR"))));
    return;
  }
  const u = session.user;
  const who = h("p.ib-who.mono", `${u.name} · ${ROLE_SHORT[u.role]}${u.entity_name ? ` · ${u.entity_name}` : ""} · `,
    u.telegram ? "Telegram linked" : h("a", { href: "#/signin" }, "Telegram not linked"));
  const list = h("div.ib-list");
  const empty = h("section.panel.panel-pad.ib-empty", { hidden: true },
    h("p", "Nothing yet. You'll get an alert when a recycler that concerns you crosses the audit threshold."),
    h("p.muted", "To try it: ", h("a", { href: "#/judge" }, "invent a fraudster in Judge mode"),
      ", or send yourself a test from the ", h("a", { href: "#/preflight" }, "pre-flight check"), "."));
  view.append(who, list, empty);

  const open = new Set();                 // ids whose email body is expanded, kept across polls
  let seen = "";
  async function poll() {
    if (!view.contains(list)) return;      // page left
    try {
      const { items, unread: n } = await api("/api/inbox");
      const sig = JSON.stringify(items.map((m) => [m.id, m.email, m.telegram]));
      if (sig !== seen) { seen = sig; draw(items); }
      if (n) { await api("/api/inbox/read", { method: "POST", body: {} }); unread(0); }
    } catch (err) { console.error(err); }
    setTimeout(poll, 3000);
  }
  poll();

  function chan(label, state) {
    const [cls, ic, word] = CH[state] || ["off", null, state];
    return h("span.ib-ch." + cls, ic ? icon(ic, 12) : null, h("b", label), word);
  }

  function draw(items) {
    empty.hidden = items.length > 0;
    list.replaceChildren(...items.map((m) => {
      const body = h("div.ib-mail", { hidden: !open.has(m.id) }, h("div.md", { html: markdown(m.notice_md) }));
      const toggle = h("button.ib-subj", { type: "button", "aria-expanded": String(open.has(m.id)), onclick: () => {
        const show = body.hidden;
        body.hidden = !show;
        toggle.setAttribute("aria-expanded", String(show));
        show ? open.add(m.id) : open.delete(m.id);
      } }, icon("chevR", 14), h("span.tl", "Email"), h("span", m.subject));
      return h("article.panel.ib-msg" + (m.test ? ".test" : ""),
        h("header.ib-top",
          h("div", bandTag(m.band), " ", h("a", { href: `#/report/${m.recycler_id}` }, h("b", m.recycler), " ", h("span.mono", m.recycler_id)),
            m.test ? h("span.ib-test", "TEST") : null),
          h("span.mono.ib-time", `${m.at.slice(11, 16)} · score ${fmt(m.score)}`)),
        h("p.ib-why", WHY[m.why] || m.why),
        h("div.ib-bubble", { "aria-label": "Message text" }, m.text),
        h("div.ib-chs", chan("In app", "sent"), chan("Email", m.email), chan("Telegram", m.telegram),
          m.note ? h("span.ib-note", m.note) : null),
        toggle, body);
    }));
  }
}
