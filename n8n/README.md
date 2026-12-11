# n8n alerts workflow

`epr-alerts.workflow.json` receives an alert from the app and sends two messages:

```
Webhook (POST /webhook/epr-alert) → Audit notice to HTML → Send email → Telegram messages → Telegram → Respond to app
```

- **Email** goes to `notify_email`: a comma list of the judge's email and every account the flag concerns (monitors, the plant's owner, the companies that bought from it), plus `regulator_email` if one is set in `.env`. Subject and summary, then the full audit notice and a report link.
- **Telegram messages** (a Code node, source in `telegram-messages.js`) makes one message per entry in `telegram_targets`, the people who pressed **Connect Telegram**. The app writes each text (`features/messages.py`, one wording per role) and n8n sends it as is; the node's own wording is only a fallback for old payloads. **Telegram** sends each one privately, retrying twice if the connection drops. There is no group chat.
- If email or Telegram fails, the workflow carries on. It answers `{"email": "sent" | "failed: …", "telegram": "sent to N chats" | "failed: …" | null, "chats": […]}`, and the app's **Alerts** page shows that.
- After editing `telegram-messages.js`, run `python n8n/build_workflow.py` to copy it into the JSON, then re-import (step 2).

The app builds the payload in `features/alerts.py` (the contract is in `handoff/alerts-n8n.md`). Recipients come from the app's environment, so this JSON holds no addresses or secrets.

## 1. Run n8n locally

The app and n8n run on the same laptop, so the webhook never needs to be public. n8n only needs outbound internet, to reach Telegram and Gmail.

```powershell
# Docker Desktop must be running
docker run -d --name n8n --restart unless-stopped -p 5678:5678 -v n8n_data:/home/node/.n8n n8nio/n8n
# runs in the background and comes back with Docker Desktop. Stop: docker stop n8n   Start again: docker start n8n
# logs: docker logs -f n8n   (workflows and credentials live in the n8n_data volume, so they survive restarts)
# or, without Docker (if n8n refuses your Node version, use Docker or Node 22):
npx n8n
```

Open http://localhost:5678 and create the owner account (it stays local).

## 2. Import the workflow

Go to **Workflows → Import from File** and pick `n8n/epr-alerts.workflow.json`. Or, from the command line (the container name is in `docker ps`):

```powershell
docker cp n8n/epr-alerts.workflow.json n8n:/tmp/wf.json
docker exec n8n n8n import:workflow --input=/tmp/wf.json
```

Re-importing over the existing workflow drops its credentials (the file has none): open **Send email** and **Telegram** and pick them again, then **Publish**. From Git Bash, put `MSYS_NO_PATHCONV=1` before `docker exec … /tmp/…`, or it rewrites the path. A CLI `publish:workflow` only takes effect after `docker restart n8n`.

## 3. Credentials

**Telegram**
1. In Telegram, message **@BotFather**, send `/newbot`, and copy the token.
2. In n8n, open the **Telegram** node, then Credential → Create new, and paste the token.
3. Put the same token in `.env` as `TELEGRAM_BOT_TOKEN` (step 4). People link their own chats from the app; no group or chat id is needed.

**Email (Gmail SMTP)**
1. The Google account needs 2-Step Verification. Then go to https://myaccount.google.com/apppasswords and create an app password.
2. In n8n, open the **Send email** node, then Credential → Create new (SMTP): host `smtp.gmail.com`, port `465`, SSL on, user = the Gmail address, password = the app password.
3. Gmail sends as that account, whatever the From field says.

## 4. Publish and connect the app

Press **Publish** on the workflow (n8n 2.x; in 1.x it's the **Active** toggle). The production URL is `http://localhost:5678/webhook/epr-alert`. (`/webhook-test/…` only works while the editor is listening for a test event.) Tested with n8n 2.29.

Put the settings in a file named `.env` in the project folder (next to `server.py`). It is git-ignored, so the token and addresses stay on your laptop:

```ini
# .env  (never commit; server.py reads it at start, a variable set in the terminal wins)
N8N_WEBHOOK_URL=http://localhost:5678/webhook/epr-alert
TELEGRAM_BOT_TOKEN=<the same bot token>
# ALERT_REGULATOR_EMAIL=<optional inbox that gets every alert; a Monitor account does the same>
# EPR_PUBLIC_URL=http://<laptop LAN IP>:8600   (report links that work from a phone)
```

Then just run `python server.py`. It prints `.env: N8N_WEBHOOK_URL, …` (names only) so you can see what it picked up.

**Personal Telegram (accounts):** with `TELEGRAM_BOT_TOKEN` set, a signed-in user can press **Connect Telegram** on their account page (`#/signin`), open the bot (button or QR code) and press **Start**: the app reads that `/start <code>` with `getUpdates` and stores their chat id. The app only reads the bot's messages while a link is waiting, and the bot must have no webhook set (n8n only sends with it, so that's the default).

Then open http://127.0.0.1:8600/#/alerts and press **Send test alert**. Within a few seconds the email and the Telegram message arrive, and the row turns green.

## Troubleshooting

| Alerts page shows | Cause |
|---|---|
| `N8N_WEBHOOK_URL not set` | Not in `.env` (or the file isn't next to `server.py`, or is named `.env.txt`), and not set in the terminal |
| `n8n unreachable` | n8n isn't running, or the port isn't 5678 |
| `HTTP 404` | The workflow isn't published (**Active** in n8n 1.x), or the path isn't `epr-alert` |
| Email `failed: Invalid login` | Wrong app password, or 2-Step Verification is off |
| apppasswords page says "not available for your account" | 2-Step Verification is off (a passkey isn't 2SV), or it only uses a security key: add phone/Authenticator as a step. Leave SMTP *Client Host Name* empty |
| Telegram `failed: … Forbidden: bot was blocked by the user` | That person blocked or deleted the bot: they press Connect Telegram again |
| Telegram shows `–` | Nobody the alert concerns has connected Telegram |
| Connect Telegram says linking is off | `TELEGRAM_BOT_TOKEN` isn't in `.env`; restart `python server.py` after editing it |
| Pressed Start, page keeps waiting | The link expired (15 min) or was already used: press Connect Telegram again. `GET /api/telegram` shows the last error (e.g. a webhook is set on the bot: `deleteWebhook`) |

## Before a demo: pre-flight check

Open **Alerts → Pre-flight check** (`#/preflight`). It checks `.env`, that n8n answers, that the workflow is published and current (a dry run that sends nothing), the Telegram bot, that Gmail is reachable, the accounts, and whether phones can reach the laptop, each with the fix when something's wrong. Below it:
- **Create demo accounts** from one inbox you can read: `you+monitor@`, `you+plant@` (plant invented in Judge mode), `you+company@` (Spicenest Foods, B05), password `password`.
- **Send test** to one account proves the Gmail login and that person's Telegram.
- **Use my Telegram for all demo accounts**: after linking one, one phone gets all three role messages.
- **Sign in as** switches between demo roles in one click.

Every alert also lands in the person's **inbox** (top-bar bell, `#/inbox`), word for word, with whether email and Telegram got through. If the venue internet dies, sign in as the plant or company and show it there.
