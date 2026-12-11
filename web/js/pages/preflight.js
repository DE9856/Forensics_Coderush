// Pre-flight check (owner: Deepesh): is every piece of the alert demo working, and demo accounts in one click.
// See features/preflight.py.
import { h, icon, reveal } from "../core.js";
import { ROLE_SHORT, api, session, signIn } from "../auth.js";

const MARK = { ok: ["ok", "check", "OK"], warn: ["warn", "alert", "Check"], fail: ["bad", "x", "Fix"], off: ["off", null, "Off"] };
const EMAIL_KEY = "epr-demo-email";

export function render(view, ctx) {
  const rerun = h("button.btn", { type: "button", onclick: () => run() }, icon("reset"), h("span", "Run again"));
  ctx.setActions(rerun);
  const head = h("section.page-head", h("div", h("h1.h-page", "Pre-flight check"),
    h("p.lede", "Run this at the venue before the judges arrive. Every part of the alert demo, checked in a few seconds: ",
      h("b", "n8n, the workflow, the Telegram bot, Gmail, accounts and phones"), ".")));
  const summary = h("div.pf-sum");
  const rows = h("ol.pf-list");
  const checks = h("section.panel.pf-checks", h("div.panel-head", h("h2.h-sec", "Checks"), summary), rows);

  // demo accounts
  const email = h("input.input", { type: "email", placeholder: "you@gmail.com", value: localStorage.getItem(EMAIL_KEY) || "",
    "aria-label": "Your email" });
  const seedMsg = h("p.pf-msg", { hidden: true });
  const seedBtn = h("button.btn.primary", { type: "submit" }, h("span", "Create demo accounts"));
  const seedForm = h("form.pf-seed", { onsubmit: seed },
    h("div.field", h("label", "An inbox you can read"), email,
      h("p.au-help", "Makes three accounts that all land in this inbox: ", h("span.mono", "you+monitor@"), ", ",
        h("span.mono", "you+plant@"), " (its plant is invented in Judge mode) and ", h("span.mono", "you+company@"),
        " (Spicenest Foods, B05). Password ", h("b.mono", "password"), ".")),
    seedBtn, seedMsg);
  const share = h("div.pf-share");
  const people = h("tbody");
  const demo = h("section.panel.pf-demo",
    h("div.panel-head", h("h2.h-sec", "Demo accounts"), h("a.btn.ghost", { href: "#/inbox" }, "Open your inbox")),
    h("div.pf-pad", seedForm, share),
    h("div.tbl-wrap", h("table.tbl.pf-tbl", h("thead", h("tr", h("th", "Account"), h("th", "Role"), h("th", "Telegram"),
      h("th", "Test alert"), h("th", ""))), people)));

  view.append(head, checks, demo);
  reveal([head, checks, demo]);
  run();
  drawPeople();

  async function run() {
    rerun.disabled = true;
    summary.replaceChildren(h("span.pf-wait.mono", "Checking…"));
    rows.replaceChildren(...["Settings", "n8n", "Workflow", "Telegram", "Gmail", "Accounts", "Phones"].map((l) =>
      h("li.pf-row.wait", h("span.pf-dot"), h("div", h("b", l), h("p.pf-detail", "Checking…")))));
    try {
      const { checks: cs } = await api("/api/preflight");
      rows.replaceChildren(...cs.map((c) => {
        const [cls, ic, word] = MARK[c.status] || MARK.fail;
        return h("li.pf-row." + cls, h("span.pf-dot", { title: word }, ic ? icon(ic, 13) : null),
          h("div", h("b", c.label), h("p.pf-detail", c.detail), c.fix ? h("p.pf-fix", icon("arrowR", 12), c.fix) : null),
          h("span.pf-word.mono", word));
      }));
      const bad = cs.filter((c) => c.status === "fail").length, warn = cs.filter((c) => c.status === "warn").length;
      summary.replaceChildren(h("span.pf-tot." + (bad ? "bad" : warn ? "warn" : "ok"),
        bad ? `${bad} to fix` : warn ? `Ready, ${warn} to check` : "All clear: ready for the demo"));
    } catch (err) {
      summary.replaceChildren(h("span.pf-tot.bad", err.message));
    }
    rerun.disabled = false;
  }

  async function seed(e) {
    e.preventDefault();
    seedBtn.disabled = true;
    seedMsg.hidden = true;
    try {
      const out = await api("/api/demo/seed", { method: "POST", body: { email: email.value } });
      localStorage.setItem(EMAIL_KEY, email.value.trim());
      const made = out.accounts.filter((a) => a.created).length;
      seedMsg.className = "pf-msg ok";
      seedMsg.textContent = made ? `Created ${made} account${made > 1 ? "s" : ""}. Password: password.` : "They already exist.";
    } catch (err) {
      seedMsg.className = "pf-msg bad";
      seedMsg.textContent = err.message;
    }
    seedMsg.hidden = false;
    seedBtn.disabled = false;
    drawPeople();
    run();
  }

  async function drawPeople() {
    let accounts = [];
    try { ({ accounts } = await api("/api/accounts")); } catch (err) { console.error(err); }
    const me = session.user;
    const demoLeft = accounts.filter((a) => a.demo && !a.telegram && (!me || a.id !== me.id)).length;
    const tip = me && me.telegram && demoLeft
      ? h("div.pf-tip", h("p", `Want every demo role's message on your phone? Link ${demoLeft} demo account${demoLeft > 1 ? "s" : ""} to your Telegram too.`),
        h("button.btn", { type: "button", onclick: async (e) => {
          e.currentTarget.disabled = true;
          try { await api("/api/demo/share-telegram", { method: "POST", body: {} }); } catch (err) { console.error(err); }
          drawPeople(); run();
        } }, "Use my Telegram for all demo accounts"))
      : !accounts.some((a) => a.telegram) && accounts.length
        ? h("p.au-help", "No one has Telegram yet: ", h("a", { href: "#/signin" }, "sign in as one account and press Connect Telegram"),
          ", then come back here to share it with the other demo accounts.")
        : null;
    share.replaceChildren(...(tip ? [tip] : []));
    people.replaceChildren(...accounts.map((a) => {
      const res = h("span.pf-res");
      const send = h("button.btn", { type: "button", onclick: () => test(a, send, res) }, "Send test");
      return h("tr",
        h("td", h("b", a.name), a.demo ? h("span.pf-demo-tag", "DEMO") : null, h("div.sub2.mono", a.email)),
        h("td", ROLE_SHORT[a.role], a.entity_name ? h("div.sub2", a.entity_name) : null),
        h("td", a.telegram ? h("span.al-ok", icon("check", 13), "linked") : h("span.muted", "email only")),
        h("td", h("div.pf-test", send, res)),
        h("td.r", a.demo && (!me || me.id !== a.id)
          ? h("button.btn.ghost", { type: "button", onclick: async () => { await signIn(a.email, "password"); drawPeople(); } }, "Sign in as")
          : me && me.id === a.id ? h("span.muted", "signed in") : null));
    }));
  }

  async function test(a, btn, res) {
    btn.disabled = true;
    res.replaceChildren(h("span.muted", "Sending…"));
    try {
      const { alert_id: id, recycler_id: rid } = await api("/api/preflight/test", { method: "POST", body: { account_id: a.id } });
      for (let i = 0; i < 20; i++) {           // n8n answers within a few seconds
        await new Promise((r) => setTimeout(r, 1000));
        const e = (await api("/api/alerts")).items.find((x) => x.id === id);
        if (e && e.status !== "sending") {
          const tg = a.telegram ? e.telegram : null;
          res.replaceChildren(e.status === "sent"
            ? h("span", mark("Email", e.email), tg != null ? mark("Telegram", tg) : null, h("span.sub2", ` about ${rid}`))
            : h("span.al-bad", icon("x", 12), e.error || e.status));
          break;
        }
      }
    } catch (err) {
      res.replaceChildren(h("span.al-bad", err.message));
    }
    btn.disabled = false;
  }
}

const mark = (label, v) => v == null ? null : String(v).startsWith("failed")
  ? h("span.al-bad.pf-m", { title: String(v) }, icon("x", 12), `${label} failed`)
  : h("span.al-ok.pf-m", icon("check", 12), `${label} sent`);
