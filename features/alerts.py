"""Email + Telegram alerts through n8n (owner: Deepesh). See handoff/alerts-n8n.md.

Listens for hub's "recycler_flagged" event and POSTs the audit notice to an n8n webhook,
which emails the regulator and messages the brands holding that recycler's certificates on Telegram.
Signed-up accounts (features/accounts.py) are added by role: every monitor, the flagged plant's owner,
and the companies whose brands bought its certificates. Each gets the email, and a Telegram DM once linked.

Configuration (environment variables, read when an alert is sent; never commit their values):
    N8N_WEBHOOK_URL          e.g. http://localhost:5678/webhook/epr-alert   (required to send)
    ALERT_REGULATOR_EMAIL    inbox that receives every audit notice
    ALERT_TELEGRAM_CHAT_ID   Telegram chat (group or user) that receives the brand warnings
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
from features import accounts
from hub import on, route

IST = timezone(timedelta(hours=5, minutes=30))
_LOCK = threading.Lock()
LOG = []          # newest last; each entry is a dict, updated in place when n8n answers
SENT = set()      # recycler ids already alerted this session (re-armed by reset)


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
    base = os.environ.get("EPR_PUBLIC_URL", "http://127.0.0.1:8600").rstrip("/")
    brand_ids = [str(b) for b in held.index]
    people = accounts.recipients(rid, brand_ids, context)
    regulator = os.environ.get("ALERT_REGULATOR_EMAIL") or None
    emails = [context.get("notify_email")] + [p["email"] for p in people]
    emails = [e for i, e in enumerate(emails) if e and e != regulator and e not in emails[:i]]
    group_chat = os.environ.get("ALERT_TELEGRAM_CHAT_ID") or None
    # who n8n messages on Telegram: the group first, then each linked person (a chat once, even if listed twice)
    targets = ([{"chat_id": str(group_chat), "name": "Brand alerts group", "role": "group", "why": "group"}] if group_chat else [])
    for p in people:
        if p["telegram_chat_id"] and all(t["chat_id"] != str(p["telegram_chat_id"]) for t in targets):
            targets.append({"chat_id": str(p["telegram_chat_id"]), "name": p["name"], "role": p["role"], "why": p["why"],
                            "entity": p.get("entity")})
    return {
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
        "telegram_chat_id": group_chat,
        "telegram_chat_ids": [t["chat_id"] for t in targets],
        "telegram_targets": targets,
        "recipients": [{"name": p["name"], "email": p["email"], "role": p["role"], "why": p["why"],
                        "telegram": bool(p["telegram_chat_id"])} for p in people],
        "source": context.get("source") or source,
        "report_url": f"{base}/#/report/{rid}",
    }


def _post(entry, payload):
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
    r = payload["recycler"]
    entry = {"id": len(LOG) + 1, "at": payload["sent_at"], "recycler_id": rid, "name": r["name"],
             "score": r["score"], "band": r["band"], "previous": previous, "source": payload["source"],
             "brands": [b["id"] for b in payload["brands"]], "notify_email": bool(payload["notify_email"]),
             "to": [{"name": p["name"], "role": p["role"], "why": p["why"]} for p in payload["recipients"]],
             "status": "sending", "email": None, "telegram": None, "error": None}
    with _LOCK:
        LOG.append(entry)
        SENT.add(rid)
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


@route("GET", "/api/alerts")
def list_alerts(req):
    with _LOCK:
        items = [dict(e) for e in reversed(LOG)]
    return {"configured": configured(), "items": items}


@route("POST", "/api/alerts/test")
def test_alert(req):
    rid = (req.body or {}).get("recycler_id", "R07")
    if rid not in {r["id"] for r in hub.STATE["bundle"]["recyclers"]}:
        return 404, {"error": f"unknown recycler {rid!r}"}
    return send(rid, previous=None, source="test", context={"source": "test"})
