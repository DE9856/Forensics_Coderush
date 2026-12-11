// Create an account (owner: Deepesh): name, email, password and one of three roles. See features/accounts.py.
import { h, icon, reveal, store } from "../core.js";
import { session, signUp } from "../auth.js";

export const ROLES = [
  { id: "monitor", title: "Monitor", who: "Regulator / CPCB officer",
    gets: "Every recycler that crosses the audit threshold, with the full audit notice." },
  { id: "plant", title: "Recycling plant", who: "Owner of a registered plant",
    gets: "An alert when your own plant is flagged, with the reasons, before the inspector arrives." },
  { id: "company", title: "Company", who: "Brand buying EPR certificates",
    gets: "An alert when a recycler you bought certificates from is flagged, so you can check them before filing." },
];
export const DEMO_HINT = h("span", "Demo accounts use ", h("b.mono", "password"), " as the password.");

export function render(view) {
  const { recyclers, brands } = store.data;
  const st = { role: "monitor" };

  const head = h("section.page-head", h("div", h("h1.h-page", "Create an account"),
    h("p.lede", "Pick who you are. Your role decides which alerts reach your inbox: ",
      h("b", "nothing else changes"), ", the whole dashboard stays open to everyone.")));

  const name = h("input.input", { type: "text", maxlength: 80, autocomplete: "name", placeholder: "e.g. Priya Sharma", required: true });
  const email = h("input.input", { type: "email", autocomplete: "email", placeholder: "you@example.com", required: true });
  const pw = h("input.input", { type: "password", autocomplete: "new-password", minlength: 4, required: true });

  const cards = ROLES.map((r) => {
    const radio = h("input", { type: "radio", name: "au-role", value: r.id, checked: r.id === st.role, onchange: () => pickRole(r.id) });
    return h("label.au-role", radio, h("span.au-role-t", r.title), h("span.au-role-w", r.who));
  });

  const plantPick = h("select.input", { "aria-label": "Your plant" },
    h("option", { value: "JUDGE" }, "I'll create my plant in Judge mode"),
    h("optgroup", { label: "Registered plants" },
      recyclers.map((r) => h("option", { value: r.id }, `${r.id} · ${r.name}, ${r.state}`))));
  const brandPick = h("select.input", { "aria-label": "Your company" },
    brands.map((b) => h("option", { value: b.id }, `${b.id} · ${b.name}`)));
  const plantField = h("div.field", h("label", "Your plant"), plantPick,
    h("p.au-help", "Inventing one in Judge mode? Type this same email there, and the plant becomes yours once it's created."));
  const brandField = h("div.field", h("label", "Your company"), brandPick);

  const err = h("p.au-err", { role: "alert", hidden: true });
  const submit = h("button.btn.primary.au-submit", { type: "submit" }, h("span", "Create account"), icon("arrowR"));
  const form = h("form.panel.au-form", { novalidate: true, onsubmit: go },
    h("div.field", h("label", "I am a"), h("div.au-roles", { role: "radiogroup" }, cards)),
    plantField, brandField,
    h("div.au-2", h("div.field", h("label", "Name"), name), h("div.field", h("label", "Email"), email)),
    h("div.field", h("label", "Password"), pw, h("p.au-help", DEMO_HINT.cloneNode(true))),
    session.user ? h("p.au-note", `You're signed in as ${session.user.name}. Creating an account signs you in as the new one.`) : null,
    err, submit,
    h("p.au-alt", "Already have an account? ", h("a", { href: "#/signin" }, "Sign in")));

  const getsT = h("h2.h-sec"), getsP = h("p.au-gets"), getsWho = h("div.tl");
  const side = h("aside.panel.au-side", getsWho, getsT, getsP,
    h("ul.au-legend", ROLES.map((r) => h("li", h("b", r.title), " ", r.gets))));

  view.append(head, h("div.au-grid", form, side));
  reveal([head, form, side]);
  
  pickRole(st.role);

  function pickRole(id) {
    st.role = id;
    plantField.hidden = id !== "plant";
    brandField.hidden = id !== "company";
    const r = ROLES.find((x) => x.id === id);
    getsWho.replaceChildren(h("span.ref", "ALERTS"), `  What a ${r.title.toLowerCase()} receives`);
    getsT.textContent = r.title;
    getsP.textContent = r.gets;
    for (const c of cards) c.classList.toggle("on", c.querySelector("input").value === id);
  }

  async function go(e) {
    e.preventDefault();
    err.hidden = true;
    submit.disabled = true;
    try {
      const entity = st.role === "plant" ? plantPick.value : st.role === "company" ? brandPick.value : null;
      const u = await signUp({ name: name.value, email: email.value, password: pw.value, role: st.role, entity });
      location.hash = u.role === "plant" && u.entity === "judge" ? "#/judge" : "#/alerts";
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    }
    submit.disabled = false;
  }
}
