"""Pre-flight check and demo accounts (owner: Deepesh): know the demo works before the judges arrive.

    GET  /api/preflight              every check at once: {checks: [{id, label, status, detail, fix}], at}
                                     status is ok | warn | fail | off (not configured, by choice)
    POST /api/preflight/test         {account_id} send a real test alert to that one account (email + Telegram)
    POST /api/demo/seed              {email} create Monitor, Plant and Company demo accounts at email+monitor@… etc.
    POST /api/demo/share-telegram    (signed in, Telegram linked) link the same chat to every demo account,
                                     so one phone gets all three role messages

The workflow check posts an alert with no recipients to n8n: nothing is sent, but it proves the workflow is
published and current. Checks run in parallel, each with a short timeout, so the page answers in a few seconds.
"""
import json
import os
import re
import socket
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import hub
from features import accounts, alerts, qr, telegram_link
from hub import route

DEMO = [  # (role, alias, name, entity): the plant is invented in Judge mode, the company buys from it (B05)
    ("monitor", "monitor", "Meera Iyer", None),
    ("plant", "plant", "Ravi Kumar", "JUDGE"),
    ("company", "company", "Anita Desai", "B05"),
]


def _res(id, label, status, detail, fix=None):
    return {"id": id, "label": label, "status": status, "detail": detail, "fix": fix}


def _port(req):
    m = re.search(r":(\d+)$", req.headers.get("Host") or "")
    return int(m.group(1)) if m else 80


# ------------------------------------------------------------------ the checks
def check_settings():
    have = [k for k in ("N8N_WEBHOOK_URL", "TELEGRAM_BOT_TOKEN", "ALERT_REGULATOR_EMAIL", "EPR_PUBLIC_URL") if os.environ.get(k)]
    missing = [k for k in ("N8N_WEBHOOK_URL", "TELEGRAM_BOT_TOKEN") if k not in have]
    if missing:
        return _res("settings", "Settings (.env)", "fail", f"Missing: {', '.join(missing)}. Set: {', '.join(have) or 'nothing'}.",
                    "Add them to .env next to server.py (see n8n/README.md), then restart python server.py.")
    return _res("settings", "Settings (.env)", "ok", f"Set: {', '.join(have)}.")


def check_n8n():
    url = os.environ.get("N8N_WEBHOOK_URL")
    if not url:
        return _res("n8n", "n8n is running", "off", "N8N_WEBHOOK_URL is not set.")
    u = urllib.parse.urlparse(url)
    try:
        with urllib.request.urlopen(f"{u.scheme}://{u.netloc}/healthz", timeout=3) as r:
            ok = r.status == 200
    except (urllib.error.URLError, OSError) as e:
        return _res("n8n", "n8n is running", "fail", f"No answer from {u.netloc}: {getattr(e, 'reason', e)}",
                    "Open Docker Desktop, then run: docker start -a n8n")
    return _res("n8n", "n8n is running", "ok" if ok else "fail", f"{u.netloc} answers.")


def check_workflow():
    url = os.environ.get("N8N_WEBHOOK_URL")
    if not url:
        return _res("workflow", "Alert workflow published", "off", "N8N_WEBHOOK_URL is not set.")
    dry = {"event": "preflight", "recycler": {"id": "R00", "name": "Pre-flight dry run", "state": "-", "score": 0,
           "band": "LOW", "previous_score": None, "reasons": []}, "audit_notice_md": "dry run", "brands": [],
           "notify_email": None, "regulator_email": None, "telegram_targets": [], "report_url": "-"}
    req = urllib.request.Request(url, data=json.dumps(dry).encode(), method="POST", headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            out = json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        fix = "In n8n, open 'EPR-Forensics alerts' and press Publish." if e.code == 404 else None
        return _res("workflow", "Alert workflow published", "fail", f"n8n answered HTTP {e.code}.", fix)
    except (urllib.error.URLError, OSError, ValueError) as e:
        return _res("workflow", "Alert workflow published", "fail", f"No usable answer: {getattr(e, 'reason', e)}")
    if "chats" not in out:
        return _res("workflow", "Alert workflow published", "warn", "Published, but it's an older version.",
                    "Re-import n8n/epr-alerts.workflow.json (n8n/README.md, step 2) and Publish.")
    return _res("workflow", "Alert workflow published", "ok", "Published and current (dry run sent nothing).")


def check_telegram():
    if not os.environ.get("TELEGRAM_BOT_TOKEN"):
        return _res("telegram", "Telegram bot", "off", "TELEGRAM_BOT_TOKEN is not set: no Connect Telegram, email only.",
                    "Add TELEGRAM_BOT_TOKEN to .env.")
    try:
        bot = telegram_link.bot_username()
        hook = telegram_link._call("getWebhookInfo").get("url")
    except RuntimeError as e:
        return _res("telegram", "Telegram bot", "fail", str(e),
                    "Check the token in .env (BotFather → /mybots → API Token) and the internet connection.")
    if hook:
        return _res("telegram", "Telegram bot", "warn", f"@{bot} has a webhook set, so Connect Telegram can't read /start.",
                    "Open https://api.telegram.org/bot<token>/deleteWebhook once.")
    return _res("telegram", "Telegram bot", "ok", f"@{bot} answers.")


def check_gmail():
    try:
        with socket.create_connection(("smtp.gmail.com", 465), timeout=3):
            pass
    except OSError as e:
        return _res("gmail", "Gmail reachable", "fail", f"Can't reach smtp.gmail.com:465 ({e}).",
                    "No internet, or the network blocks port 465: switch to a phone hotspot.")
    return _res("gmail", "Gmail reachable", "ok", "smtp.gmail.com:465 is reachable. The login itself is tested by Send test below.")


def check_accounts():
    accs = accounts.all_accounts()
    by = {r: [a for a in accs if a["role"] == r] for r in accounts.ROLES}
    linked = sum(bool(a.get("telegram_chat_id")) for a in accs)
    detail = ", ".join(f"{len(v)} {accounts.ROLES[r].lower()}" for r, v in by.items()) + f"; {linked} with Telegram."
    if not accs:
        return _res("accounts", "Accounts", "warn", "Nobody has signed up: alerts reach no one.",
                    "Create the demo accounts below.")
    missing = [accounts.ROLES[r] for r, v in by.items() if not v]
    if missing:
        return _res("accounts", "Accounts", "warn", detail, f"No {', '.join(missing)} yet: create the demo accounts below.")
    return _res("accounts", "Accounts", "ok" if linked else "warn", detail,
                None if linked else "Sign in as one of them and press Connect Telegram.")


def check_phones(port):
    addrs = qr.lan_addresses(port)
    reach = [a for a in addrs if a["reachable"]]
    if not addrs:
        return _res("phones", "Phones can connect", "fail", "This laptop has no network address.", "Join the Wi-Fi or a phone hotspot.")
    if not reach:
        return _res("phones", "Phones can connect", "warn", "The app only listens on this laptop.",
                    "Restart with: python server.py --host 0.0.0.0")
    a = reach[0]
    public = os.environ.get("EPR_PUBLIC_URL", "")
    if not public or "127.0.0.1" in public or "localhost" in public:
        return _res("phones", "Phones can connect", "warn",
                    f"Phones can open http://{a['ip']}:{port}, but links in alerts point to this laptop only.",
                    f"Add EPR_PUBLIC_URL=http://{a['ip']}:{port} to .env so report links open on phones.")
    return _res("phones", "Phones can connect", "ok", f"http://{a['ip']}:{port} ({a.get('adapter') or 'network'}).")


@route("GET", "/api/preflight")
def preflight(req):
    port = _port(req)
    jobs = [check_settings, check_n8n, check_workflow, check_telegram, check_gmail, check_accounts, lambda: check_phones(port)]
    with ThreadPoolExecutor(max_workers=len(jobs)) as ex:
        futures = [ex.submit(j) for j in jobs]
        checks = []
        for j, f in zip(jobs, futures):
            try:
                checks.append(f.result(timeout=20))
            except Exception as e:     # one broken check must not hide the others
                checks.append(_res(getattr(j, "__name__", "check"), "Check", "fail", f"{type(e).__name__}: {e}"))
    return {"checks": checks, "at": datetime.now().isoformat(timespec="seconds")}


# ------------------------------------------------------------------ test alerts and demo accounts
def _test_recycler(a):
    """A recycler whose alert makes sense for this account: its plant, a plant it bought from, or the top risk."""
    with hub.LOCK:
        b, d = hub.STATE["bundle"], hub.STATE["d"]
        ids = {r["id"] for r in b["recyclers"]}
        if a["role"] == "plant" and a.get("entity") in ids:
            return a["entity"]
        if a["role"] == "company":
            t = d["transfers"]
            sellers = t[t.to_id == a.get("entity")].groupby("from_id").tonnes.sum().sort_values(ascending=False)
            score = {r["id"]: r["score"] for r in b["recyclers"]}
            for rid in sellers.index:
                if score.get(rid, 0) >= hub.FLAG_SCORE:
                    return rid
            if len(sellers):
                return sellers.index[0]
        return max(b["recyclers"], key=lambda r: r["score"])["id"]


@route("POST", "/api/preflight/test")
def test_account(req):
    a = accounts.get((req.body or {}).get("account_id"))
    if not a:
        return 404, {"error": "unknown account"}
    rid = _test_recycler(a)
    e = alerts.send(rid, previous=None, source="test", context={"source": "test", "only_account": a["id"]})
    return {"alert_id": e["id"], "recycler_id": rid, "name": e["name"]}


def _alias(email, tag):
    local, _, domain = email.partition("@")
    return f"{local.split('+')[0]}+{tag}@{domain}"


@route("POST", "/api/demo/seed")
def seed(req):
    base = str((req.body or {}).get("email") or "").strip().lower()
    if "@" not in base or "." not in base.partition("@")[2] or " " in base:
        return 400, {"error": "Type an email address you can read, e.g. you@gmail.com."}
    out = []
    for role, tag, name, entity in DEMO:
        email = _alias(base, tag)
        try:
            a = accounts.create_account({"name": name, "email": email, "password": "password", "role": role, "entity": entity},
                                        demo=True)
            out.append({"email": email, "role": role, "created": True, "id": a["id"]})
        except LookupError:
            a = next((x for x in accounts.all_accounts() if x["email"] == email), None)
            out.append({"email": email, "role": role, "created": False, "id": a and a["id"]})
        except accounts.BadInput as e:
            return 400, {"error": str(e)}
    return {"accounts": out, "password": "password"}


@route("POST", "/api/demo/share-telegram")
def share_telegram(req):
    me = accounts.user_for(req)
    if not me:
        return 401, {"error": "Sign in first."}
    chat = me.get("telegram_chat_id")
    if not chat:
        return 400, {"error": "Connect Telegram on your account first."}
    n = 0
    for a in accounts.all_accounts():
        if a.get("demo") and a["id"] != me["id"] and a.get("telegram_chat_id") != chat:
            accounts.set_telegram(a["id"], chat)
            n += 1
    return {"linked": n}
