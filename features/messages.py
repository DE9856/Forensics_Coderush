"""The words of an alert (owner: Deepesh): email subject and the Telegram text for each role.

Written here, in the app, so the in-app inbox shows exactly what each person was sent, even when n8n or the
internet is down. alerts.py puts the text in each telegram_targets entry; the n8n Code node sends it as is
(n8n/telegram-messages.js keeps the same wording only as a fallback for older payloads).
"""
import math


def _round(x):
    """Math.round, as the n8n JavaScript did it (halves go up)."""
    return int(math.floor(float(x) + 0.5))


def _in(n):
    """Indian digit grouping, like toLocaleString('en-IN'): 123456 -> 1,23,456."""
    s = str(abs(n))
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        s = ",".join(groups + [tail])
    return ("-" if n < 0 else "") + s


def tonnes(x):
    return f"{_in(_round(x))} t"


def email_subject(p):
    r = p["recycler"]
    return f"[EPR-Forensics] Audit recommended: {r['name']} ({r['id']}, {r['band']}, score {_round(r['score'])})"


def telegram_text(role, p, entity=None):
    """The Telegram message for one reader: role is monitor, plant or company; entity is the company's brand id."""
    r, brands = p["recycler"], p.get("brands") or []
    score = _round(r["score"])
    why = "\n".join(f"• {x['label']}: {x['text']}" for x in r["reasons"])
    labels = ", ".join(x["label"] for x in r["reasons"])
    tail = f"\n\nReport: {p['report_url']}"
    if role == "plant":
        return (f"⚠️ Your plant {r['name']} ({r['id']}) has been flagged for audit: {r['band']} risk, score {score}/100.\n\n"
                f"What the checks found:\n{why}\n\n"
                "Expect the regulator to ask for your electricity bills, e-way bills and sales records." + tail)
    if role == "company":
        mine = next((b for b in brands if b["id"] == entity), None)
        held = (f"You ({mine['name']}) hold {tonnes(mine['tonnes'])} of EPR certificates from this recycler."
                if mine else "You bought EPR certificates from this recycler.")
        return (f"⚠️ Certificate risk: {r['name']} ({r['id']}, {r['state']}) is now {r['band']} risk, score {score}/100.\n\n"
                f"{held} If they are fake, your EPR return is short by that amount: check them before filing.\n\n"
                f"Why: {labels}" + tail)
    prev = r.get("previous_score")
    was = " (test alert)." if prev is None else f" (was {_round(prev)})."
    exposed = ("Brands exposed: " + ", ".join(f"{b['name']} {tonnes(b['tonnes'])}" for b in brands) + "."
               if brands else "No brand holds its certificates yet.")
    return (f"⚠️ Audit recommended: {r['name']} ({r['id']}, {r['state']}), {r['band']} risk, score {score}/100{was}\n\n"
            f"{why}\n\n{exposed}\nThe full audit notice is in your email." + tail)
