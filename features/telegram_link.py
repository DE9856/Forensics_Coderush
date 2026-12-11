"""Link a signed-in account to its own Telegram chat (owner: Deepesh). See handoff/alerts-n8n.md, "v2 roles".

Flow: the user presses "Connect Telegram" -> POST /api/auth/telegram/link returns a t.me/<bot>?start=<code> link ->
they press Start in Telegram -> the bot receives "/start <code>" -> we store their chat id on the account and
the bot answers "Linked". Alerts then reach them privately (alerts.py puts the chat in telegram_targets; n8n sends).

The server reads the bot's messages with getUpdates (long polling), only while a link is waiting, so nothing
runs when nobody is linking. The bot must have no webhook set (n8n only sends with it, so that's the default).

Configuration: TELEGRAM_BOT_TOKEN (the same bot n8n uses; env var only, never commit it).

    POST /api/auth/telegram/link     (signed in) -> {url, bot, code, expires_in}
    POST /api/auth/telegram/unlink   (signed in) -> {user}
    GET  /api/telegram               -> {configured, bot, waiting}
"""
import json
import os
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from features import accounts
from hub import route

CODE_TTL = 15 * 60              # seconds a link code stays valid
_LOCK = threading.Lock()
PENDING = {}                    # code -> (account_id, expires_at)
STATE = {"bot": None, "offset": 0, "thread": None, "error": None}


def _token():
    return os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()


def _call(method, params=None, timeout=10):
    """Call the Bot API; returns the result or raises RuntimeError with Telegram's description."""
    base = os.environ.get("TELEGRAM_API_URL", "https://api.telegram.org").rstrip("/")   # override only for tests
    url = f"{base}/bot{_token()}/{method}"
    data = urllib.parse.urlencode(params or {}).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=data), timeout=timeout) as res:
            out = json.loads(res.read())
    except urllib.error.HTTPError as e:
        try:
            out = json.loads(e.read())
        except ValueError:
            raise RuntimeError(f"Telegram answered HTTP {e.code}") from None
    except (urllib.error.URLError, OSError) as e:
        raise RuntimeError(f"Telegram unreachable: {getattr(e, 'reason', e)}") from None
    if not out.get("ok"):
        raise RuntimeError(out.get("description") or "Telegram refused the request")
    return out["result"]


def bot_username():
    if not STATE["bot"]:
        STATE["bot"] = _call("getMe")["username"]
    return STATE["bot"]


def _say(chat_id, text):
    try:
        _call("sendMessage", {"chat_id": chat_id, "text": text})
    except RuntimeError as e:
        print(f"[telegram_link] reply to {chat_id} failed: {e}")


def _handle(msg):
    chat, text = msg.get("chat") or {}, (msg.get("text") or "").strip()
    if not text.startswith("/start") or chat.get("type") != "private":
        return
    code = text.split(maxsplit=1)[1].strip() if " " in text else ""
    with _LOCK:
        aid, exp = PENDING.pop(code, (None, 0))
    if not aid or exp < time.time():
        _say(chat["id"], "Hi! To get EPR-Forensics alerts here, sign in on the dashboard and press "
                         "\"Connect Telegram\" on your account page. That link expires after 15 minutes.")
        return
    a = accounts.set_telegram(aid, chat["id"])
    if not a:
        return
    role = accounts.ROLES[a["role"]]
    what = {"monitor": "every recycler that crosses the audit threshold",
            "plant": "your plant being flagged for audit",
            "company": "recyclers you bought certificates from being flagged"}[a["role"]]
    _say(chat["id"], f"Linked: {a['name']} ({role}). You'll get EPR-Forensics alerts here about {what}.")


def _poll():
    """Long-poll getUpdates while any link code is waiting; exits when none are left."""
    try:
        # skip whatever was sent before this session started waiting
        old = _call("getUpdates", {"offset": -1, "timeout": 0})
        if old:
            STATE["offset"] = old[-1]["update_id"] + 1
        while True:
            with _LOCK:
                now = time.time()
                for c in [c for c, (_, exp) in PENDING.items() if exp < now]:
                    del PENDING[c]
                if not PENDING:
                    STATE["thread"] = None
                    return
            try:
                updates = _call("getUpdates", {"offset": STATE["offset"], "timeout": 20,
                                               "allowed_updates": '["message"]'}, timeout=30)
                STATE["error"] = None
            except RuntimeError as e:
                STATE["error"] = str(e)
                print(f"[telegram_link] getUpdates failed: {e}")
                time.sleep(5)
                continue
            for u in updates:
                STATE["offset"] = u["update_id"] + 1
                if "message" in u:
                    _handle(u["message"])
    except Exception as e:  # keep the server alive whatever Telegram does
        STATE["error"] = str(e)
        print(f"[telegram_link] poller stopped: {e}")
        with _LOCK:
            STATE["thread"] = None


def _ensure_poller():
    with _LOCK:
        if STATE["thread"] is None:
            STATE["thread"] = threading.Thread(target=_poll, daemon=True, name="telegram-link")
            STATE["thread"].start()


@route("POST", "/api/auth/telegram/link")
def link(req):
    a = accounts.user_for(req)
    if not a:
        return 401, {"error": "Sign in first."}
    if not _token():
        return 503, {"error": "Telegram linking is off: start the server with TELEGRAM_BOT_TOKEN set."}
    try:
        bot = bot_username()
    except RuntimeError as e:
        return 502, {"error": f"Couldn't reach the Telegram bot: {e}"}
    code = secrets.token_urlsafe(9)
    with _LOCK:
        for c in [c for c, (aid, _) in PENDING.items() if aid == a["id"]]:
            del PENDING[c]                      # one live code per account
        PENDING[code] = (a["id"], time.time() + CODE_TTL)
    _ensure_poller()
    return {"url": f"https://t.me/{bot}?start={code}", "bot": bot, "code": code, "expires_in": CODE_TTL}


@route("POST", "/api/auth/telegram/unlink")
def unlink(req):
    a = accounts.user_for(req)
    if not a:
        return 401, {"error": "Sign in first."}
    return {"user": accounts.public(accounts.set_telegram(a["id"], None))}


@route("GET", "/api/telegram")
def status(req):
    with _LOCK:
        waiting = len(PENDING)
    return {"configured": bool(_token()), "bot": STATE["bot"], "waiting": waiting, "error": STATE["error"]}
