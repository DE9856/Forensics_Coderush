// Sign in (owner: Deepesh). When already signed in, shows the account and what it receives. See features/accounts.py.
import { h, icon, reveal } from "../core.js";
import { api, onAuth, refreshUser, session, signIn, signOut } from "../auth.js";
import { DEMO_HINT, ROLES } from "./signup.js";

export function render(view) {
  const head = h("section.page-head", h("div", h("h1.h-page", "Sign in"),
    h("p.lede", "Signing in tells the alert system who you are. Monitors, plants and companies each get ",
      h("b", "the alerts that concern them"), ", by email and on Telegram.")));
  const body = h("div.au-grid");
  view.append(head, body);
  reveal([head, body]);

  const off = onAuth(() => { if (view.contains(body)) draw(); else off(); });
  draw();

  function draw() {
    body.replaceChildren(...(session.user ? signedIn(session.user) : signInForm()));
  }

  function signInForm() {
    const email = h("input.input", { type: "email", autocomplete: "email", placeholder: "you@example.com", required: true });
    const pw = h("input.input", { type: "password", autocomplete: "current-password", required: true });
    const err = h("p.au-err", { role: "alert", hidden: true });
    const submit = h("button.btn.primary.au-submit", { type: "submit" }, h("span", "Sign in"), icon("arrowR"));
    const form = h("form.panel.au-form", { novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      err.hidden = true;
      submit.disabled = true;
      try {
        await signIn(email.value, pw.value);
        location.hash = "#/alerts";
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
        submit.disabled = false;
      }
    } },
      h("div.field", h("label", "Email"), email),
      h("div.field", h("label", "Password"), pw, h("p.au-help", DEMO_HINT.cloneNode(true))),
      err, submit,
      h("p.au-alt", "No account yet? ", h("a", { href: "#/signup" }, "Create one")));
    setTimeout(() => email.focus(), 0);
    return [form, rolesAside()];
  }

  function signedIn(u) {
    const role = ROLES.find((r) => r.id === u.role);
    const card = h("section.panel.au-form",
      h("div.tl", h("span.ref", "SIGNED IN"), `  ${role.title}`),
      h("div.au-me", h("span.au-av.big", u.name.trim()[0].toUpperCase()),
        h("div", h("h2.h-sec", u.name), h("div.mono.au-mail", u.email))),
      h("dl.au-dl",
        h("dt", "Role"), h("dd", role.title),
        u.role !== "monitor" ? [h("dt", u.role === "plant" ? "Plant" : "Company"),
          h("dd", u.entity && u.entity !== "judge" ? [h("span.mono", u.entity), " · ", u.entity_name] : u.entity_name || "–")] : null,
        h("dt", "Alerts"), h("dd", role.gets),
        h("dt", "Telegram"), h("dd", u.telegram ? "Linked: alerts also arrive as a private message" : "Not linked yet: alerts come by email")),
      telegramBox(u),
      u.role === "plant" && u.entity === "judge"
        ? h("p.au-help", "Your plant doesn't exist yet. Create it in ", h("a", { href: "#/judge" }, "Judge mode"),
          " and type ", h("b", u.email), " as the email.") : null,
      h("div.au-row", h("a.btn.primary", { href: "#/alerts" }, h("span", "Open alerts"), icon("arrowR")),
        h("button.btn", { type: "button", onclick: () => signOut() }, "Sign out")));
    return [card, rolesAside()];
  }
}

// "Connect Telegram": get a one-time t.me link, show it as a button and a QR code, wait until the bot links the chat
function telegramBox(u) {
  const box = h("div.au-tg");
  if (u.telegram) {
    box.append(h("button.btn", { type: "button", onclick: async (e) => {
      e.currentTarget.disabled = true;
      try { await api("/api/auth/telegram/unlink", { method: "POST", body: {} }); } catch (err) { console.error(err); }
      refreshUser();
    } }, "Unlink Telegram"));
    return box;
  }
  const msg = h("p.au-help");
  const start = h("button.btn.primary", { type: "button", onclick: connect }, icon("arrowR"), h("span", "Connect Telegram"));
  box.append(h("p.au-help", "Get your alerts as a private Telegram message too, written for your role."), start, msg);
  return box;

  async function connect() {
    start.disabled = true;
    msg.textContent = "";
    let link;
    try {
      link = await api("/api/auth/telegram/link", { method: "POST", body: {} });
    } catch (err) {
      msg.replaceChildren(h("span.au-bad", err.message));
      start.disabled = false;
      return;
    }
    const qr = h("div.au-qr", { "aria-label": `QR code for ${link.url}` });
    box.replaceChildren(
      h("div.au-tg-link", qr, h("div",
        h("b", `Open @${link.bot} and press Start`),
        h("p.au-help", "On this computer, use the button. On your phone, scan the code. The link works once and expires in 15 minutes."),
        h("a.btn.primary", { href: link.url, target: "_blank", rel: "noopener" }, h("span", "Open Telegram"), icon("arrowR")),
        h("p.au-wait.mono", "Waiting for Start…"))));
    loadQr().then((make) => {
      const q = make(0, "M"); q.addData(link.url); q.make();
      qr.innerHTML = q.createSvgTag({ cellSize: 1, margin: 2, scalable: true });
    }).catch(() => qr.replaceChildren(h("span.mono.au-help", link.url)));
    const until = Date.now() + link.expires_in * 1000;
    const tick = async () => {
      if (!box.isConnected) return;                       // page left or redrawn
      if (Date.now() > until) { box.querySelector(".au-wait").textContent = "The link expired. Reload to try again."; return; }
      try { if ((await api("/api/auth/me")).user?.telegram) { refreshUser(); return; } } catch { /* try again */ }
      setTimeout(tick, 2000);
    };
    setTimeout(tick, 2000);
  }
}

let qrLib;
function loadQr() {
  qrLib ??= new Promise((ok, bad) => {
    if (typeof window.qrcode === "function") return ok(window.qrcode);
    const s = document.createElement("script");
    s.src = "/js/vendor/qrcode.js";
    s.onload = () => ok(window.qrcode);
    s.onerror = () => { qrLib = null; bad(new Error("could not load /js/vendor/qrcode.js")); };
    document.head.append(s);
  });
  return qrLib;
}

function rolesAside() {
  return h("aside.panel.au-side", h("div.tl", h("span.ref", "ROLES"), "  Who gets which alert"),
    h("ul.au-legend", ROLES.map((r) => h("li", h("b", r.title), h("span.au-who2", r.who), r.gets))));
}
