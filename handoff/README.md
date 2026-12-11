# Hackathon handoff: team SKY-FLYERS

**For a teammate's Claude:** read this whole file first, then your feature's brief. Follow the ownership and merge rules below. Three people work on this repo at the same time.

We were shortlisted for round 2. The working prototype (EPR-Forensics) already flags fake plastic-recycling certificates with 6 physics and data checks on simulated data. In the hackathon we build features one per person:

| Feature | Owner | Branch | Brief | State |
|---|---|---|---|---|
| Judge becomes the fraudster: invent a recycler, scored live | Aravindh | `feature/judge-mode` | [`judge-mode.md`](judge-mode.md) | merged (PR #1) |
| Real QR scanning from a phone, live recovery ledger | Balaji | `feature/qr-scan` | in git history: `git show b18f64e:handoff/qr-scan.md` | merged (PR #3) |
| Email + Telegram alerts through n8n; accounts by role (Monitor, Plant, Company) | Deepesh | `feature/alerts-n8n`, `feature/roles` | [`alerts-n8n.md`](alerts-n8n.md) | merged (PR #2, #4) |
| **Evidence ledger**: hash-chained record of certificates, meter readings and scans; tamper and double-sell demos | Balaji | `feature/ledger` | [`ledger.md`](ledger.md) | **to build** |

What we promised the judges (slide 12 of the deck, `PRESENTATION_SCRIPT.md`): *"you invent a recycler, enter its power load, claims and truck trips, and our six checks score it live. That proves nothing is hardcoded"*; *"a waste picker scans a real pack on a phone, and the brand's recovery ledger updates live"*; *"when a recycler crosses the audit threshold, the regulator gets the audit notice by email and brands holding its certificates get"* a message. The deck and script originally said SMS; they now say Telegram (slides 9 and 12, notes, script).

## The app in 60 seconds

- **Run:** `pip install -r requirements.txt`, then `python server.py`, then open http://127.0.0.1:8600. Use `--host 0.0.0.0` to reach it from a phone on the same Wi-Fi, and `--port` to change the port.
- **Backend (Python, standard library HTTP server, plus pandas and networkx):**
  - `checks.py`: the 6 checks and the risk score. `run_all(d)` returns `(ranking, bills, graph)`. **Don't change scoring logic**: the pitch numbers depend on it.
  - `bundle.py`: `build_bundle(d)` turns the dataset into the JSON that `GET /api/data` serves.
  - `hub.py`: **the shared plumbing for all three features**: the live dataset, rescoring, routes and events. Read its docstring.
  - `server.py`: HTTP, static files, `/api/data`, `/api/audit?r=R07` (markdown audit notice), `/api/meter/verify`, `POST /api/reset`. At startup it imports every module in `features/`.
  - `features/judge.py`, `features/qr.py`, `features/alerts.py`: one file per feature, stubs for now.
  - `data/*.csv`: the simulated dataset: 15 recyclers `R01`–`R15`, 6 brands `B01`–`B06`, FY 2025–26 (months `2025-04` … `2026-03`).
- **Frontend (vanilla JS ES modules, no build step, no npm):** `web/index.html` → `web/js/app.js` (sidebar `NAV`, hash router `#/page/arg`) → `web/js/pages/<page>.js`, each exporting `render(view, ctx)`. The helpers are in `web/js/core.js`: `h()` element builder, `store.data` (the `/api/data` bundle), `loadData()` (refetch it), `fmt`, `pct`, `icon`, `tip`. Charts are in `web/js/charts.js`.
- On Windows, run `checks.py` with `PYTHONIOENCODING=utf-8` or it crashes printing `→`.

## How features plug in (no edits to server.py)

```python
# features/<yours>.py
from hub import route, on, LOCK, STATE, copy_data, rebuild

@route("POST", "/api/thing")
def thing(req):                 # req.body (parsed JSON), req.query, req.raw, req.client
    with LOCK:
        d = copy_data()         # dict of DataFrames; never modify STATE["d"] in place
        ...                     # append rows
        rebuild(d, reason="thing", context={...})   # rescoring + events
    return {"ok": True}         # or (status, obj) or (status, text, content_type)

@on("recycler_flagged")         # score went from <30 to >=30 during a rebuild
def flagged(recycler_id, score, band, previous, reason, context): ...
```

- `rebuild()` takes about 0.7 s (all six checks over 2,200 truck bills). Fine for clicks, not for a loop.
- `POST /api/reset` reloads the CSVs and drops all live changes. If your feature keeps its own in-memory state (a scan log, alert log, dedupe set), clear it in an `@on("rebuilt")` listener when `reason == "reset"`.
- The data is in memory only: live changes vanish on restart. That's intended. **Never write to `data/*.csv`.**
- After a change, the frontend's `store.data` is stale. Call `await loadData()` from `core.js` before re-rendering.

## Who owns what (this avoids merge conflicts)

| Files | Owner |
|---|---|
| `features/judge.py`, `web/js/pages/judge.js`, `web/css/judge.css` | Aravindh |
| `features/qr.py`, `web/js/pages/qr.js`, `web/css/qr-live.css`, `web/scan.html` + `web/js/scan.js`, `web/js/vendor/`; ledger: `features/ledger.py`, `web/js/pages/ledger.js`, `web/css/ledger.css` | Balaji |
| `features/alerts.py`, `web/js/pages/alerts.js`, `web/css/alerts.css`, new `n8n/`; accounts: `features/accounts.py`, `web/js/auth.js`, `web/js/pages/signin.js` + `signup.js`, `web/css/auth.css` | Deepesh |
| `hub.py`, `server.py`, `bundle.py`, `checks.py`, `web/js/core.js`, `web/js/app.js`, `web/css/app.css`, `web/css/pages.css`, `data/`, the `.pptx` | **shared: avoid editing** |

The nav entries, CSS links and page stubs for all three features are already on `master`. If you really must change a shared file (for example `report.js` to show a judge-made recycler properly, or `hub.py`):
1. Keep the change small, and say so in your commit message (`shared: …`).
2. Tell the other two in the group chat, so they can merge `master` soon after.
3. Prefer adding new lines over editing existing ones. Icons: reuse those already in `core.js` (`qr`, `scan`, `alert`, `file`, `check`, `shield`, `zap`, …) rather than adding new ones.

Styles: put them in your own CSS file and prefix your classes (`jm-`, `qrl-`, `al-`), so they never clash.

## Git workflow

```bash
git clone https://github.com/DE9856/Forensics_Coderush.git && cd Forensics_Coderush
git checkout feature/<yours>                 # judge-mode | qr-scan | alerts-n8n
# work, commit often, push your branch:
git push
# pick up others' merged work (do this before starting each session):
git fetch origin && git merge origin/master
```

- Commit and push to **your branch only**. Never push straight to `master`.
- When a piece works end to end, open a PR into `master` (`gh pr create --base master`). Once it shows no conflicts, the author may merge it themselves (team decision, 2026-12-11), and should then tell the group chat. Small PRs, often, beat one big PR at the end.
- Merge order is flexible: each feature runs alone. Alerts listen for an event that judge mode and QR trigger, but alerts can be tested by themselves with `POST /api/alerts/test`.
- Never commit secrets: no Telegram bot token, SMTP password or n8n URL in code. Read them from environment variables. `.env` is already in `.gitignore`.
- Don't touch the `.pptx` on feature branches. It is binary and can't be merged. Deepesh edits it on `master`.

## Project memory on feature branches

`.claude/CLAUDE.md` loads `.project-memory/MEMORY.md` into every Claude session, so your Claude sees the team's memory too.
- **Don't edit `MEMORY.md` on a feature branch.** It would conflict three ways. Keep your progress in the **Status** section at the bottom of your own brief.
- Appending lines to `.project-memory/history/YYYY-MM-DD.md` is fine: `.gitattributes` merges those files by keeping lines from both sides.

## The integrated demo (what all three add up to)

1. A judge opens **Judge mode**, invents "Shady Plastics" (150 kW, 900 t/month, trucks covering Mumbai → Bengaluru in 3 h), types their own email, and presses Score.
2. The checks score it live: Critical, with physics, mass balance and logistics red flags. It appears in the ranking and on the map.
3. Because the score crossed 30, **alerts** fire: everyone it concerns hears within seconds: monitors, the plant's owner (the judge, if signed up as a plant) and the companies that bought from it, by email and, if they pressed Connect Telegram, a private Telegram message written for their role.
4. Balaji hands the judge a phone. They scan a printed pack QR (or a real pack from a shop), and the brand's recovery ledger on **QR ground truth** ticks up live.
5. On **Evidence ledger**, the judge tries to cheat the record: edits an old meter reading (the chain breaks at exactly that entry) and tries to sell an already-sold certificate to a second brand (refused). *"Physics catches the lie; the ledger makes sure it can't be rewritten or sold twice."*

Rehearse this flow on the venue network early: phones and laptops must reach each other, and n8n must be reachable.

## Open questions (decide in the group chat)

- Which rubric scores the final round (25 points for functionality/demo?). That decides how much time goes into polish versus robustness.
- Where n8n runs: n8n Cloud trial or local (`npx n8n` / Docker). See `alerts-n8n.md`.
- Venue Wi-Fi often isolates clients. Fallback: a phone hotspot shared by the laptop and the scanning phone.
