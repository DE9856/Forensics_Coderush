"""Local accounts with three roles (owner: Deepesh). See handoff/alerts-n8n.md, "v2 roles".

Roles decide who an alert goes to:
    monitor   the regulator: every flagged recycler
    plant     one recycler (an existing one, or the one its owner invents in Judge mode): its own flag
    company   one brand B01-B06: any flagged recycler that sold certificates to it

Everything stays on this laptop: accounts and sessions live in state/accounts.json (git-ignored,
never under data/). Passwords are stored as salted PBKDF2 hashes. A session is a random token the
browser keeps in localStorage and sends as the X-EPR-Session header. Reset leaves accounts alone;
only a plant's link to a judge-made recycler is dropped, because that recycler is gone.

    POST /api/auth/signup   {name, email, password, role, entity}  -> {token, user}
    POST /api/auth/signin   {email, password}                     -> {token, user}
    POST /api/auth/signout
    GET  /api/auth/me                                             -> {user} (user is null when signed out)
    GET  /api/accounts                                            -> {accounts}: who gets alerts
"""
import hashlib
import hmac
import json
import os
import secrets
import threading
from datetime import datetime, timedelta, timezone

import hub
from hub import on, route

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILE = os.environ.get("EPR_ACCOUNTS_FILE") or os.path.join(ROOT, "state", "accounts.json")
ROLES = {"monitor": "Monitor", "plant": "Recycling plant", "company": "Company"}
PENDING = "judge"           # a plant account whose plant will be invented in Judge mode
IST = timezone(timedelta(hours=5, minutes=30))
_LOCK = threading.RLock()
_DB = None                  # {"accounts": [...], "sessions": {token: account_id}}


class BadInput(ValueError):
    pass


# ------------------------------------------------------------------ storage
def _db():
    global _DB
    with _LOCK:
        if _DB is None:
            try:
                with open(FILE, encoding="utf-8") as f:
                    _DB = json.load(f)
            except FileNotFoundError:
                _DB = {}
            _DB.setdefault("accounts", [])
            _DB.setdefault("sessions", {})
        return _DB


def _save():
    with _LOCK:
        os.makedirs(os.path.dirname(FILE), exist_ok=True)
        tmp = FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(_db(), f, indent=1)
        os.replace(tmp, FILE)


def _hash(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 120_000).hex()


# ------------------------------------------------------------------ helpers
def _entity_name(role, entity):
    if not entity:
        return None
    if entity == PENDING:
        return "Plant to be created in Judge mode"
    # No hub.LOCK here: callers may hold _LOCK, and Judge mode holds hub.LOCK while alerts take _LOCK
    # (opposite order = deadlock). The bundle is replaced whole on every rebuild, never edited, so one read is safe.
    b = hub.STATE["bundle"]
    if role == "plant":
        r = next((x for x in b["recyclers"] if x["id"] == entity), None)
        return r["name"] if r else None
    br = next((x for x in b["brands"] if x["id"] == entity), None)
    return br["name"] if br else None


def public(a):
    """An account as the browser may see it: never the password hash."""
    return {"id": a["id"], "name": a["name"], "email": a["email"], "role": a["role"], "role_label": ROLES[a["role"]],
            "entity": a.get("entity"), "entity_name": _entity_name(a["role"], a.get("entity")),
            "telegram": bool(a.get("telegram_chat_id")), "demo": bool(a.get("demo")), "created": a["created"]}


def user_for(req):
    """The signed-in account for a request, or None."""
    token = (req.headers.get("X-EPR-Session") or "").strip()
    if not token:
        return None
    with _LOCK:
        db = _db()
        aid = db["sessions"].get(token)
        return next((a for a in db["accounts"] if a["id"] == aid), None)


def _open_session(a):
    token = secrets.token_urlsafe(24)
    with _LOCK:
        _db()["sessions"][token] = a["id"]
        _save()
    return {"token": token, "user": public(a)}


def _text(body, key, label, max_len=120):
    v = body.get(key)
    if not isinstance(v, str) or not v.strip():
        raise BadInput(f"{label} is required.")
    v = v.strip()
    if len(v) > max_len:
        raise BadInput(f"{label} is too long.")
    return v


def _email(body):
    e = _text(body, "email", "Email", 200).lower()
    local, _, domain = e.partition("@")
    if not local or "." not in domain or any(c.isspace() for c in e):
        raise BadInput(f"{e!r} doesn't look like an email address.")
    return e


def set_telegram(account_id, chat_id):
    """Store (or with None, clear) the Telegram chat an account's alerts go to. Returns the account or None."""
    with _LOCK:
        a = next((x for x in _db()["accounts"] if x["id"] == account_id), None)
        if a:
            a["telegram_chat_id"] = None if chat_id is None else str(chat_id)
            _save()
        return a


# ------------------------------------------------------------------ who gets an alert
def recipients(rid, brand_ids, context=None):
    """Accounts that should hear about recycler rid being flagged, each with the reason they get it."""
    context = context or {}
    judge_email = (context.get("notify_email") or "").strip().lower()
    out = []
    with _LOCK:
        for a in _db()["accounts"]:
            why = None
            if a["role"] == "monitor":
                why = "monitor"
            elif a["role"] == "plant" and (a.get("entity") == rid or judge_email == a["email"]):
                why = "own plant"
            elif a["role"] == "company" and a.get("entity") in brand_ids:
                why = "bought its certificates"
            if why:
                out.append({**public(a), "why": why, "telegram_chat_id": a.get("telegram_chat_id")})
    return out


# ------------------------------------------------------------------ events
@on("rebuilt")
def _rebuilt(reason, context):
    """Link a plant account to the recycler its owner just invented (the newest one wins); unlink plants that no longer exist."""
    changed = False
    with hub.LOCK:
        live = {r["id"] for r in hub.STATE["bundle"]["recyclers"]}
    with _LOCK:
        for a in _db()["accounts"]:
            if a["role"] != "plant":
                continue
            if (reason == "judge" and context.get("recycler_id") and a.get("entity") != context["recycler_id"]
                    and (context.get("notify_email") or "").strip().lower() == a["email"]):
                a["entity"] = context["recycler_id"]
                changed = True
            elif a.get("entity") not in (None, PENDING) and a["entity"] not in live:
                a["entity"] = PENDING      # its judge-made recycler was deleted or reset away
                changed = True
        if changed:
            _save()


# ------------------------------------------------------------------ routes
def create_account(body, demo=False):
    """Validate and store a new account from {name, email, password, role, entity}. Returns the account dict.
    Raises BadInput (400) or LookupError (409, email taken)."""
    name = _text(body, "name", "Name", 80)
    email = _email(body)
    password = body.get("password")
    if not isinstance(password, str) or len(password) < 4:
        raise BadInput("Password must be at least 4 characters.")
    role = body.get("role")
    if role not in ROLES:
        raise BadInput("Pick a role: Monitor, Recycling plant or Company.")
    entity = (body.get("entity") or "").strip().upper() or None
    b = hub.STATE["bundle"]
    recyclers = {r["id"] for r in b["recyclers"]}
    brands = {x["id"] for x in b["brands"]}
    if role == "monitor":
        entity = None
    elif role == "plant":
        if entity == PENDING.upper():
            entity = PENDING
        elif entity not in recyclers:
            raise BadInput("Pick your recycling plant, or 'I'll create it in Judge mode'.")
    elif entity not in brands:
        raise BadInput("Pick the company (brand) you work for.")
    with _LOCK:
        db = _db()
        if any(a["email"] == email for a in db["accounts"]):
            raise LookupError(f"{email} already has an account. Sign in instead.")
        salt = secrets.token_hex(16)
        a = {"id": secrets.token_hex(6), "name": name, "email": email, "role": role, "entity": entity,
             "salt": salt, "pw": _hash(password, salt), "telegram_chat_id": None, "demo": bool(demo),
             "created": datetime.now(IST).isoformat(timespec="seconds")}
        db["accounts"].append(a)
        _save()
        return a


def get(account_id):
    with _LOCK:
        return next((a for a in _db()["accounts"] if a["id"] == account_id), None)


def all_accounts():
    with _LOCK:
        return list(_db()["accounts"])


@route("POST", "/api/auth/signup")
def signup(req):
    try:
        a = create_account(req.body or {})
    except BadInput as e:
        return 400, {"error": str(e)}
    except LookupError as e:
        return 409, {"error": str(e)}
    return _open_session(a)


@route("POST", "/api/auth/signin")
def signin(req):
    body = req.body or {}
    email = str(body.get("email") or "").strip().lower()
    password = body.get("password") if isinstance(body.get("password"), str) else ""
    with _LOCK:
        a = next((x for x in _db()["accounts"] if x["email"] == email), None)
        if not a or not hmac.compare_digest(a["pw"], _hash(password, a["salt"])):
            return 401, {"error": "Wrong email or password."}
        return _open_session(a)


@route("POST", "/api/auth/signout")
def signout(req):
    token = (req.headers.get("X-EPR-Session") or "").strip()
    with _LOCK:
        if _db()["sessions"].pop(token, None) is not None:
            _save()
    return {"ok": True}


@route("GET", "/api/auth/me")
def me(req):
    a = user_for(req)
    return {"user": public(a) if a else None}


@route("GET", "/api/accounts")
def accounts(req):
    with _LOCK:
        items = [public(a) for a in _db()["accounts"]]
    order = list(ROLES)
    return {"accounts": sorted(items, key=lambda a: (order.index(a["role"]), a["name"].lower()))}
