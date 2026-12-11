// Local accounts (owner: Deepesh): the session token, the signed-in user, and the top-bar account chip.
// The token lives in localStorage and goes to the server as X-EPR-Session; see features/accounts.py.
import { h, icon } from "./core.js";

const KEY = "epr-session";
export const session = { user: null };
const subs = new Set();
export const onAuth = (fn) => { subs.add(fn); return () => subs.delete(fn); };
const changed = () => subs.forEach((fn) => fn(session.user));

/** fetch JSON with the session header; throws Error(server's message) on a non-2xx answer. */
export async function api(path, { method = "GET", body } = {}) {
  const headers = {};
  const token = localStorage.getItem(KEY);
  if (token) headers["X-EPR-Session"] = token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `The server answered ${res.status}`);
  return data;
}

export async function refreshUser() {
  if (!localStorage.getItem(KEY)) { session.user = null; changed(); return null; }
  try {
    session.user = (await api("/api/auth/me")).user;
  } catch { session.user = null; }
  if (!session.user) localStorage.removeItem(KEY);
  changed();
  return session.user;
}

function start({ token, user }) {
  localStorage.setItem(KEY, token);
  session.user = user;
  changed();
  return user;
}
export const signIn = (email, password) => api("/api/auth/signin", { method: "POST", body: { email, password } }).then(start);
export const signUp = (spec) => api("/api/auth/signup", { method: "POST", body: spec }).then(start);
export async function signOut() {
  try { await api("/api/auth/signout", { method: "POST", body: {} }); } catch { /* signed out locally anyway */ }
  localStorage.removeItem(KEY);
  session.user = null;
  changed();
}

export const ROLE_SHORT = { monitor: "Monitor", plant: "Plant", company: "Company" };

/** Top-bar chip: "Sign in" when signed out; inbox (with unread count), "Name · Role" and sign out when signed in. */
export function accountChip() {
  const el = h("div.au-chip");
  const badge = h("span.au-badge", { hidden: true });
  let timer;
  const draw = (u) => {
    clearTimeout(timer);
    if (!u) {
      el.replaceChildren(h("a.btn.ghost.au-in", { href: "#/signin" }, icon("lock", 15), "Sign in"));
      return;
    }
    el.replaceChildren(
      h("a.au-inbox", { href: "#/inbox", title: "Your alerts", "aria-label": "Your alerts" }, icon("alert", 16), badge),
      h("a.au-who", { href: "#/signin", title: `${u.email}${u.entity_name ? ` · ${u.entity_name}` : ""}` },
        h("span.au-av", u.name.trim()[0].toUpperCase()),
        h("span.au-txt", h("b", u.name), h("span", ROLE_SHORT[u.role]))),
      h("button.btn.ghost.au-out", { type: "button", onclick: () => signOut() }, "Sign out"));
    poll();
  };
  async function poll() {
    clearTimeout(timer);
    if (!session.user) return;
    try { unread((await api("/api/inbox")).unread); } catch { /* server restarting: try again */ }
    timer = setTimeout(poll, 3000);
  }
  pokers.add(poll);
  onAuth(draw);
  draw(session.user);
  return el;
}

const pokers = new Set();
/** Check the inbox now instead of at the next poll (call after something sent an alert). */
export function pokeInbox() { for (const f of pokers) f(); }

/** Update the inbox badge everywhere (the inbox page calls this after marking messages read). */
export function unread(n) {
  for (const b of document.querySelectorAll(".au-badge")) {
    b.hidden = !n;
    b.textContent = n > 9 ? "9+" : String(n || "");
  }
}
