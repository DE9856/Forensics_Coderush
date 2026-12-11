# Email + Telegram alerts through n8n (owner: Deepesh, branch `feature/alerts-n8n`)

**For Deepesh's Claude:** read [`README.md`](README.md) in this folder first: the run commands, `hub.py`, file ownership and git rules are there. Then build this.

## Goal

When a recycler's risk score crosses the audit threshold (from below 30 to 30 or above), then within seconds:
- the **regulator** (a demo inbox, plus the judge's own email if they typed one in Judge mode) gets an **email** with the audit notice;
- the **brands holding that recycler's certificates** get a **Telegram** message. For the demo, this goes to a team Telegram group (or each brand maps to a chat).

The deck and script say "SMS". We're doing Telegram instead (free, instant, no SMS provider). Update slide 12 and `PRESENTATION_SCRIPT.md` on `master`.

## Your files

- `features/alerts.py`: backend (stub exists)
- `web/js/pages/alerts.js`: the alert log page at `#/alerts` (stub exists, in the sidebar under *Live verification*)
- `web/css/alerts.css`: your styles; prefix classes with `al-`
- `n8n/` (new): the exported workflow JSON (`n8n/epr-alerts.workflow.json`) and a short `n8n/README.md` on how to import it and set up credentials

## Backend: `features/alerts.py`

- Listen on `@on("recycler_flagged")`, with arguments `recycler_id, score, band, previous, reason, context`.
- Build the payload and **POST it to n8n in a background thread** (listeners run inside the request; never block it). Use `urllib.request` from the standard library: no new dependencies.
- Read the webhook URL from the environment variable `N8N_WEBHOOK_URL`. If it's unset, log the alert as "not sent: N8N_WEBHOOK_URL not set" rather than crashing.
- Record every alert in an in-memory log: time, recycler, score, channels, and n8n's response or error.
- Send at most one alert per recycler per session. Clear the log and that set on `@on("rebuilt")` with `reason == "reset"`.
- Routes:
  - `GET /api/alerts`: the log, newest first
  - `POST /api/alerts/test` with body `{"recycler_id": "R07"}`: fire an alert for an existing flagged recycler without needing Judge mode. This is your test path until Aravindh's branch merges.

Payload contract (n8n depends on it; keep it stable):

```json
{
  "event": "recycler_flagged",
  "sent_at": "2026-12-11T10:42:00+05:30",
  "recycler": {"id": "R16", "name": "Shady Plastics", "state": "Karnataka",
               "score": 85.0, "band": "CRITICAL", "previous_score": 0.0,
               "reasons": [{"label": "Physics (electricity limit)", "text": "Claimed up to 900 t/month, but ..."}]},
  "audit_notice_md": "# DRAFT AUDIT NOTICE ...",          // checks.audit_notice(rid, d, ranking)
  "brands": [{"id": "B05", "name": "Spicenest Foods", "tonnes": 820.0}],   // transfers rid -> B*, summed
  "notify_email": "judge@example.com",                     // from context, may be null
  "source": "judge",                                       // from context / reason
  "report_url": "http://<host>:8600/#/report/R16"
}
```

Get `d` and `ranking` from `hub.STATE` under `hub.LOCK`. Get the recycler's reasons and score from `hub.STATE["bundle"]["recyclers"]`.

## n8n workflow

`Webhook (POST /epr-alert)` → `Markdown` (audit_notice_md → HTML) → two branches:
1. **Send Email** to the regulator demo inbox, plus `notify_email` if present. Subject: `[EPR-Forensics] Audit recommended: {{name}} ({{band}}, score {{score}})`. Body: the HTML notice plus the report link.
2. **Telegram → Send Message**: one message per brand (Split Out on `brands`), or one summary to the team group: "⚠ {{brand}}: {{tonnes}} t of your certificates come from {{recycler}}, now {{band}} risk. Check before filing your EPR return."

Then a `Respond to Webhook` node returns `{"email": "sent", "telegram": n}` so the log shows what happened.

Setup notes:
- **Running n8n:** n8n Cloud (free trial, public HTTPS webhook) is simplest for the venue. Local runs work too: `npx n8n` (Node 18+) or `docker run -it --rm -p 5678:5678 n8nio/n8n`, with UI at http://localhost:5678.
- **Test vs production URL:** `/webhook-test/...` works only while "Listen for test event" is active in the editor. For the demo, **activate the workflow** and use `/webhook/...`.
- **Telegram:** create a bot with @BotFather to get a token, and put it in an n8n credential. Add the bot to the team group and send a message in it. Get the chat id from `https://api.telegram.org/bot<token>/getUpdates`. A bot can't message anyone who hasn't messaged it first.
- **Email:** the SMTP node with a Gmail **app password** (2FA account, then App passwords) is quicker than Gmail OAuth on a local n8n.
- Keep secrets in n8n credentials and env vars only. Export the workflow **without** credentials before committing it (n8n exports only credential names/ids, but check the JSON for tokens).

## Alerts page (`#/alerts`)

- A table of sent alerts (time, recycler, score/band, email ✓/✗, Telegram ✓/✗, error), polling `GET /api/alerts` every 3 s.
- A "Send test alert" button (picks R07), so we can show it on demand even if Judge mode isn't merged.
- Show whether `N8N_WEBHOOK_URL` is configured (`GET /api/alerts` can include `{"configured": true}`). Never show the URL itself.

## Done when

- [ ] `POST /api/alerts/test {"recycler_id":"R07"}` delivers an email and a Telegram message within about 5 s.
- [ ] With Judge mode merged, a judge-made fraudster triggers the alert automatically, and `notify_email` receives it.
- [ ] Re-scoring the same recycler doesn't resend; reset re-arms it.
- [ ] With n8n down or the URL unset, the app keeps working and the log shows the error.
- [ ] `n8n/epr-alerts.workflow.json` and `n8n/README.md` are committed, with no secrets.
- [x] Slide 12 and the script say Telegram, not SMS (slide 9 too).

## Status

_Deepesh's Claude: keep this section current (what works, what's next, any blocker). It replaces `MEMORY.md` updates on this branch._

- 2026-12-11: done in code. `features/alerts.py` (event listener, background POST, dedupe, reset re-arms, `GET /api/alerts`, `POST /api/alerts/test`); `#/alerts` page; `n8n/epr-alerts.workflow.json` + `n8n/README.md`. Tested against a mock webhook: test alert, auto-alert on crossing 30 with the judge's email, no resend, reset, n8n down, URL unset. Workflow expressions checked against a real payload.
- Config is env vars only: `N8N_WEBHOOK_URL`, `ALERT_REGULATOR_EMAIL`, `ALERT_TELEGRAM_CHAT_ID`, optional `EPR_PUBLIC_URL`.
- 2026-12-11: **real end-to-end test passed**. n8n 2.29 in Docker (container `n8n`), workflow published, Telegram (group "EPR brand alerts") + Gmail SMTP credentials set; test alert for R07 → email + Telegram both `sent`.
- Next: trigger from Judge mode once `feature/judge-mode` merges; slide 12 + script SMS → Telegram; open PR into `master`.
- **Planned v2, start only after judge mode + QR are merged (user's call, 2026-12-11):** role sign-in. Pick role (Monitor / Recycling plant / Company), pick which plant or company, type email (no password). On a crossing: the Monitor gets the audit notice, the plant gets a flagged-for-audit notice, and the company buying from it gets a certificate-risk warning. The plant is the judge's invented one; the company is whoever it sells to. Per-person Telegram too: each user messages the bot, we store their chat id. Emails go to any valid address via the Gmail SMTP credential. Then slide 12 + script: SMS → Telegram (on `master`).
- 2026-12-11, branch `feature/roles`: **v2 roles, step 1 done** (sign-up + sign-in + alert routing). Changed from the plan: a password is required (demo accounts all use `password`); signing in is optional and only decides who gets alerts.
  - `features/accounts.py`: accounts + sessions in `state/accounts.json` (git-ignored; `EPR_ACCOUNTS_FILE` overrides), salted PBKDF2 hashes, token in localStorage sent as `X-EPR-Session`. Routes `POST /api/auth/signup|signin|signout`, `GET /api/auth/me`, `GET /api/accounts`. Reset keeps accounts; a plant linked to a judge-made recycler goes back to "to be created in Judge mode".
  - Routing (`accounts.recipients`): monitor = every flag; plant = its recycler, or a waiting plant whose email the judge typed; company = flagged recycler sold certificates to its brand. `alerts.py` puts their emails in `notify_email` (comma list, n8n workflow unchanged) and adds `recipients` + `telegram_chat_ids` to the payload; the log shows who each alert went to.
  - UI: `#/signin`, `#/signup` (`web/js/pages/signin.js`, `signup.js`, `web/js/auth.js`, `web/css/auth.css`), top-bar account chip, "Who gets alerts" panel on `#/alerts`. Judge mode prefills the email with the signed-in user's (one line in Aravindh's `judge.js`).
  - Shared edits (`shared:`): `web/js/app.js` (2 routes, chip, load user at boot), `web/index.html` (auth.css link), `.gitignore` (`state/`).
  - Tested: API (sign-up validation, 409 duplicate, 401 wrong password, routing for monitor/plant/company, reset unlinks, survives restart) and headless Chrome (12/12: sign up as plant → judge email prefilled, chip, sign out, wrong password, reload keeps session, mobile layout).
- 2026-12-11: **v2 step 2 done, personal Telegram.** `features/telegram_link.py`: `POST /api/auth/telegram/link` gives a one-time `t.me/<bot>?start=<code>` (15 min), a getUpdates long-poll runs only while a code waits, `/start <code>` in a private chat stores the chat id and the bot answers "Linked"; `POST /api/auth/telegram/unlink`, `GET /api/telegram`. Needs env `TELEGRAM_BOT_TOKEN` (same bot). Account page: Connect Telegram (button + QR), switches to Linked by itself; Alerts "Who gets alerts" has a Telegram column. Payload adds `telegram_targets` [{chat_id, name, role, why, entity}], group first.
  - n8n: new Code node "Telegram messages" (`n8n/telegram-messages.js`, copied in by `python n8n/build_workflow.py`) writes one message per target by role; Respond answers `telegram: "sent to N chats" | "failed: k of N…" | null` + `chats`. Old payloads (no targets) still work.
  - Tested: fake Bot API (link, wrong code → help reply, group `/start` ignored, stale updates skipped, unlink, judge plant → n8n gets group + 3 chats); Code node + Respond expression run in Node on a real payload (all ok, one chat blocked, email fails, no chats, test alert); headless Chrome 6/6 + earlier 12/12.
  - Live n8n: new workflow imported into container `n8n` with the existing SMTP/Telegram credentials re-attached and published by CLI; needs `docker restart n8n` to take effect. Backup of the previous live workflow: export before import (scratchpad).
  - Limitation: pressing Start on an expired link gets no reply (the app isn't reading the bot then).
- 2026-12-11: **live test passed** (user): `.env` settings, n8n started with `docker start -a n8n`, plant sign-up → Connect Telegram on a phone → Shady Plastics in Judge mode → role-specific Telegram messages + emails arrived. Next: PR `feature/roles` into `master`.
- 2026-12-11: **Telegram group removed** (user's call): Telegram goes only to people who pressed Connect Telegram, one private message each, written for their role. `ALERT_TELEGRAM_CHAT_ID` and the payload's `telegram_chat_id` are gone; `ALERT_REGULATOR_EMAIL` is optional (a Monitor account does the same). The Telegram node now retries 3x, 1 s apart (a live send to the group had dropped once).
- 2026-12-11, branch `feature/demo-ready`: **demo-proofing.** `features/preflight.py` (`GET /api/preflight`: settings, n8n, workflow dry run, bot + webhook, Gmail port, accounts, phones/EPR_PUBLIC_URL; `POST /api/preflight/test {account_id}`; `POST /api/demo/seed {email}`; `POST /api/demo/share-telegram`), `#/preflight` page. In-app inbox: `alerts.INBOX`, `GET /api/inbox`, `POST /api/inbox/read`, `#/inbox` page, bell with unread count in the top bar. Message wording moved into the app (`features/messages.py`, identical to the n8n JS in 9/9 cases); n8n uses `target.text`. One chat linked to several accounts gets one message per role. Test alerts no longer mark a recycler as already alerted. Tested: API (seed, share, targeted test, one chat failing, n8n down → inbox still has it, reset clears), headless Chrome 10/10 + earlier suites.
