// Live "who was alerted" line for a recycler that was just scored (owner: Deepesh). Used by Judge mode.
// Polls /api/alerts until the alert for this recycler is delivered, then shows who got it and how.
import { h, icon } from "./core.js";
import { ROLE_SHORT, pokeInbox } from "./auth.js";

/** An element that fills in by itself. since: alerts with an id above this belong to this scoring. */
export function alertStatus(rid, since) {
  const el = h("div.as-box", h("span.as-head", icon("alert", 14), "Alerting everyone it concerns…"));
  const t0 = Date.now();
  async function poll() {
    if (!document.body.contains(el) && Date.now() - t0 > 1000) return;     // result replaced or page left
    let e;
    try { e = (await (await fetch("/api/alerts")).json()).items.find((x) => x.recycler_id === rid && x.id > since); } catch { /* retry */ }
    if (!e && Date.now() - t0 > 4000) { el.remove(); return; }            // below threshold, or alerts off: nothing to say
    if (!e || e.status === "sending") { setTimeout(poll, 700); return; }
    draw(e);
    pokeInbox();
  }
  function draw(e) {
    const ok = e.status === "sent";
    const people = e.to || [];
    const line = (label, v) => v == null ? null : String(v).startsWith("failed")
      ? h("span.as-ch.bad", { title: String(v) }, icon("x", 12), `${label} failed`)
      : h("span.as-ch.ok", icon("check", 12), `${label} ${v === "sent" ? "sent" : v}`);
    el.replaceChildren(
      h("span.as-head", icon(ok ? "check" : "alert", 14),
        `${ok ? "Alert sent to" : "Alert for"} ${people.length || "the regulator"}${people.length ? (people.length === 1 ? " person" : " people") : ""}`),
      people.length ? h("span.as-who", people.map((p) => `${p.name} (${ROLE_SHORT[p.role] || p.role})`).join(" · ")) : null,
      ok ? h("span.as-chs", line("Email", e.email), line("Telegram", e.telegram))
        : h("span.as-chs", h("span.as-ch.bad", icon("x", 12), "Not delivered: n8n is unreachable"),
          h("span.as-sub", "It's still in each person's in-app inbox.")),
      h("a.as-more", { href: "#/alerts" }, "Alert log", icon("arrowR", 12)));
    el.classList.add(ok ? "ok" : "bad");
  }
  setTimeout(poll, 400);
  return el;
}

/** The newest alert id right now, to pass as `since` before scoring. */
export async function lastAlertId() {
  try { return Math.max(0, ...(await (await fetch("/api/alerts")).json()).items.map((x) => x.id)); } catch { return 0; }
}
