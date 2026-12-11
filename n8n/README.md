# n8n alerts workflow

`epr-alerts.workflow.json` receives an alert from the app and sends two messages:

```
Webhook (POST /webhook/epr-alert) → Audit notice to HTML → Send email → Telegram → Respond to app
```

- **Email** goes to `regulator_email`, plus the judge's `notify_email` if they typed one. Subject and summary, then the full audit notice and a report link.
- **Telegram** sends one message to `telegram_chat_id`: the recycler's band and score, each brand holding its certificates with tonnes, and the reasons.
- If email or Telegram fails, the workflow carries on. It answers `{"email": "sent" | "failed: …", "telegram": …}`, and the app's **Alerts** page shows that.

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

## 3. Credentials

**Telegram**
1. In Telegram, message **@BotFather**, send `/newbot`, and copy the token.
2. In n8n, open the **Telegram** node, then Credential → Create new, and paste the token.
3. Create a Telegram group (e.g. "EPR brand alerts") and add the bot. In the group, send `/start@<bot_username>` (with privacy mode on, which is the default, bots only see commands in groups).
4. Open `https://api.telegram.org/bot<token>/getUpdates` and copy `chat.id` (group ids are negative, e.g. `-1001234567890`). If the result is empty, send the `/start@<bot_username>` command again and reload.

**Email (Gmail SMTP)**
1. The Google account needs 2-Step Verification. Then go to https://myaccount.google.com/apppasswords and create an app password.
2. In n8n, open the **Send email** node, then Credential → Create new (SMTP): host `smtp.gmail.com`, port `465`, SSL on, user = the Gmail address, password = the app password.
3. Gmail sends as that account, whatever the From field says.

## 4. Publish and connect the app

Press **Publish** on the workflow (n8n 2.x; in 1.x it's the **Active** toggle). The production URL is `http://localhost:5678/webhook/epr-alert`. (`/webhook-test/…` only works while the editor is listening for a test event.) Tested with n8n 2.29.

Start the app with the settings in the same PowerShell window:

```powershell
$env:N8N_WEBHOOK_URL = "http://localhost:5678/webhook/epr-alert"
$env:ALERT_REGULATOR_EMAIL = "<inbox that plays the regulator>"
$env:ALERT_TELEGRAM_CHAT_ID = "<group chat id from step 3>"
python server.py
```

Then open http://127.0.0.1:8600/#/alerts and press **Send test alert**. Within a few seconds the email and the Telegram message arrive, and the row turns green.

## Troubleshooting

| Alerts page shows | Cause |
|---|---|
| `N8N_WEBHOOK_URL not set` | The env var isn't set in the window that started `python server.py` |
| `n8n unreachable` | n8n isn't running, or the port isn't 5678 |
| `HTTP 404` | The workflow isn't published (**Active** in n8n 1.x), or the path isn't `epr-alert` |
| Email `failed: Invalid login` | Wrong app password, or 2-Step Verification is off |
| apppasswords page says "not available for your account" | 2-Step Verification is off (a passkey isn't 2SV), or it only uses a security key: add phone/Authenticator as a step. Leave SMTP *Client Host Name* empty |
| Telegram `failed: chat not found` | Wrong chat id, or nobody has messaged the bot / group yet |
| getUpdates gives 404 | The token in the URL is wrong: no `<>`, `bot` directly before the token, full `digits:letters` token |
| getUpdates has only a positive `id` | That's your private chat with the bot (`"type":"private"`). For the group: BotFather → Bot Settings → Group Privacy → off, re-add the bot, post in the group |
