"""Email + Telegram alerts through n8n (owner: Deepesh). See handoff/alerts-n8n.md.

Listens for hub's "recycler_flagged" event and POSTs the audit notice to an n8n webhook,
which emails and messages the people it concerns. Signed-up accounts (features/accounts.py) are picked by role:
every monitor, the flagged plant's owner, and the companies whose brands bought its certificates. Each gets the
email, and a private Telegram message once they've pressed Connect Telegram (features/telegram_link.py).

Configuration (environment variables, read when an alert is sent; never commit their values):
    N8N_WEBHOOK_URL          e.g. http://localhost:5678/webhook/epr-alert   (required to send)
    ALERT_REGULATOR_EMAIL    optional fixed inbox that gets every audit notice (a Monitor account does the same)
    EPR_PUBLIC_URL           base URL put in the report link (default http://127.0.0.1:8600)
"""
import json
import os
import threading
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

import hub
from checks import audit_notice
from features import accounts, messages
from hub import on, route

IST = timezone(timedelta(hours=5, minutes=30))
_LOCK = threading.Lock()
LOG = []          # newest last; each entry is a dict, updated in place when n8n answers
SENT = set()      # recycler ids already alerted this session (re-armed by reset); test alerts don't count
INBOX = []        # one message per person per alert, newest last: what they were sent and whether it arrived


def _now():
    return datetime.now(IST).isoformat(timespec="seconds")


def configured():
    return bool(os.environ.get("N8N_WEBHOOK_URL"))


def build_payload(rid, previous, source, context):
    with hub.LOCK:
        d, ranking, bundle = hub.STATE["d"], hub.STATE["ranking"], hub.STATE["bundle"]
        r = next(x for x in bundle["recyclers"] if x["id"] == rid)
        notice = audit_notice(rid, d, ranking)
        t = d["transfers"]
        held = t[(t.from_id == rid) & t.to_id.str.startswith("B")].groupby("to_id").tonnes.sum()
        names = d["brands"].set_index("brand_id")["name"]
    base = (os.environ.get("EPR_PUBLIC_URL") or "http://127.0.0.1:8600").rstrip("/")
    brand_ids = [str(b) for b in held.index]
    only = context.get("only_account")
    if only:                                   # a test alert for one account (pre-flight check)
        a = accounts.get(only)
        people = [{**accounts.public(a), "why": "test", "telegram_chat_id": a.get("telegram_chat_id")}] if a else []
        regulator, notify = None, None
    else:
        people = accounts.recipients(rid, brand_ids, context)
        regulator, notify = os.environ.get("ALERT_REGULATOR_EMAIL") or None, context.get("notify_email")
    emails = [notify] + [p["email"] for p in people]
    emails = [e for i, e in enumerate(emails) if e and e != regulator and e not in emails[:i]]
    # who n8n messages on Telegram: each linked person; one chat gets one message per role
    # (a demo phone linked to all three demo accounts gets all three wordings)
    targets = []
    for p in people:
        chat = str(p["telegram_chat_id"]) if p["telegram_chat_id"] else None
        if chat and all((t["chat_id"], t["role"]) != (chat, p["role"]) for t in targets):
            targets.append({"chat_id": chat, "account_id": p["id"], "name": p["name"], "role": p["role"],
                            "why": p["why"], "entity": p.get("entity")})
    payload = {
        "event": "recycler_flagged",
        "sent_at": _now(),
        "recycler": {"id": rid, "name": r["name"], "state": r["state"], "score": r["score"], "band": r["band"],
                     "previous_score": previous,
                     "reasons": [{"label": x["label"], "text": x["text"]} for x in r["reasons"]]},
        "audit_notice_md": notice,
        "brands": [{"id": b, "name": str(names.get(b, b)), "tonnes": round(float(v), 1)}
                   for b, v in held.sort_values(ascending=False).items()],
        "notify_email": ",".join(emails) or None,       # everyone but the regulator, comma-separated
        "regulator_email": regulator,
        "telegram_chat_ids": [t["chat_id"] for t in targets],
        "telegram_targets": targets,
        "recipients": [{"name": p["name"], "email": p["email"], "role": p["role"], "why": p["why"],
                        "telegram": bool(p["telegram_chat_id"])} for p in people],
        "source": context.get("source") or source,
        "report_url": f"{base}/#/report/{rid}",
        "_people": people,                     # internal: removed before sending
    }
    payload["email_subject"] = messages.email_subject(payload)
    for t in targets:
        t["text"] = messages.telegram_text(t["role"], payload, t.get("entity"))
    return payload


def _deliveries(entry, out):
    """Copy n8n's answer onto each person's inbox message: email status, and whether their Telegram chat got it."""
    chats = out.get("chats") or [] if isinstance(out, dict) else []
    by_target = {}
    for t, c in zip(entry.get("_targets", []), chats):
        by_target.setdefault(t["account_id"], []).append(bool(c.get("ok")))
    with _LOCK:
        for m in INBOX:
            if m["alert_id"] != entry["id"]:
                continue
            if entry["status"] == "sent":
                m["email"] = "failed" if str(entry.get("email") or "").startswith("failed") else "sent"
                oks = by_target.get(m["account_id"])
                m["telegram"] = "not linked" if not m["telegram_linked"] else ("sent" if oks and all(oks) else "failed")
            else:
                m["email"] = m["telegram"] = "not sent"
                m["note"] = entry.get("error")


def _post(entry, payload):
    try:
        _post_n8n(entry, payload)
    finally:
        _deliveries(entry, entry.get("response") or {})


def _post_n8n(entry, payload):
    url = os.environ.get("N8N_WEBHOOK_URL")
    if not url:
        entry.update(status="not sent", error="N8N_WEBHOOK_URL not set")
        return
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), method="POST",
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as res:
            body = res.read().decode("utf-8", "replace")
        try:
            out = json.loads(body) if body else {}
        except ValueError:
            out = {"raw": body[:300]}
        if not isinstance(out, dict):
            out = {"raw": str(out)[:300]}
        entry.update(status="sent", email=out.get("email"), telegram=out.get("telegram"), response=out)
    except urllib.error.HTTPError as e:
        entry.update(status="error", error=f"n8n answered HTTP {e.code}: {e.read().decode('utf-8', 'replace')[:300]}")
    except (urllib.error.URLError, OSError) as e:
        entry.update(status="error", error=f"n8n unreachable: {getattr(e, 'reason', e)}")


def send(rid, previous=0.0, source="manual", context=None):
    """Queue an alert for recycler rid; the POST to n8n runs in a background thread. Returns the log entry."""
    payload = build_payload(rid, previous, source, context or {})
    people = payload.pop("_people")
    r = payload["recycler"]
    entry = {"id": None, "at": payload["sent_at"], "recycler_id": rid, "name": r["name"],
             "score": r["score"], "band": r["band"], "previous": previous, "source": payload["source"],
             "brands": [b["id"] for b in payload["brands"]], "notify_email": bool(payload["notify_email"]),
             "to": [{"name": p["name"], "role": p["role"], "why": p["why"]} for p in payload["recipients"]],
             "status": "sending", "email": None, "telegram": None, "error": None,
             "_targets": payload["telegram_targets"]}
    with _LOCK:
        entry["id"] = len(LOG) + 1             # numbered under the lock: two alerts at once never share an id
        LOG.append(entry)
        if payload["source"] != "test":
            SENT.add(rid)
        for p in people:                       # the in-app copy: works even when n8n or the internet is down
            role_text = next((t["text"] for t in payload["telegram_targets"] if t["account_id"] == p["id"]), None)
            INBOX.append({"id": len(INBOX) + 1, "alert_id": entry["id"], "account_id": p["id"], "at": payload["sent_at"],
                          "recycler_id": rid, "recycler": r["name"], "band": r["band"], "score": r["score"],
                          "role": p["role"], "why": p["why"], "test": payload["source"] == "test",
                          "subject": payload["email_subject"],
                          "text": role_text or messages.telegram_text(p["role"], payload, p.get("entity")),
                          "notice_md": payload["audit_notice_md"], "report_url": payload["report_url"],
                          "telegram_linked": bool(p["telegram_chat_id"]), "email": "sending", "telegram": "sending",
                          "note": None, "read": False})
    threading.Thread(target=_post, args=(entry, payload), daemon=True).start()
    return entry


@on("recycler_flagged")
def _flagged(recycler_id, score, band, previous, reason, context):
    if recycler_id in SENT:
        return
    send(recycler_id, previous, reason, context)


@on("rebuilt")
def _rebuilt(reason, context):
    if reason == "reset":
        with _LOCK:
            LOG.clear()
            SENT.clear()
            INBOX.clear()
        return
    # A removed judge recycler frees its id, and the next one invented reuses it (R16 again): re-arm it.
    live = {r["id"] for r in hub.STATE["bundle"]["recyclers"]}
    with _LOCK:
        SENT.intersection_update(live)


@route("GET", "/api/alerts")
def list_alerts(req):
    with _LOCK:
        items = [{k: v for k, v in e.items() if not k.startswith("_")} for e in reversed(LOG)]
    return {"configured": configured(), "items": items}


@route("POST", "/api/alerts/test")
def test_alert(req):
    body = req.body or {}
    rid = body.get("recycler_id", "R07")
    if rid not in {r["id"] for r in hub.STATE["bundle"]["recyclers"]}:
        return 404, {"error": f"unknown recycler {rid!r}"}
    ctx = {"source": "test"}
    if body.get("account_id"):
        if not accounts.get(body["account_id"]):
            return 404, {"error": "unknown account"}
        ctx["only_account"] = body["account_id"]
    e = send(rid, previous=None, source="test", context=ctx)
    return {k: v for k, v in e.items() if not k.startswith("_")}


@route("GET", "/api/inbox")
def inbox(req):
    """The signed-in person's alerts: exactly what they were sent, and whether email and Telegram got through."""
    a = accounts.user_for(req)
    if not a:
        return 401, {"error": "Sign in to see your inbox."}
    with _LOCK:
        items = [dict(m) for m in reversed(INBOX) if m["account_id"] == a["id"]]
    return {"items": items, "unread": sum(not m["read"] for m in items)}


@route("POST", "/api/inbox/read")
def inbox_read(req):
    a = accounts.user_for(req)
    if not a:
        return 401, {"error": "Sign in first."}
    with _LOCK:
        for m in INBOX:
            if m["account_id"] == a["id"]:
                m["read"] = True
    return {"ok": True}
